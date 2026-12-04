"""Ciclo de vida da assinatura contra o Stripe de teste (ver conftest.py)."""

import time

from .conftest import DAY, run


def test_subscribing_grants_the_plan_credits_once(lab):
    async def scenario():
        await lab.subscribe("starter")
        state = await lab.wait_for(lambda s: s["plan"] == "starter")
        await lab.deliver_events()  # reentrega: idempotente
        again = await lab.state()
        return state, again

    state, again = run(scenario())
    assert state["status"] == "active"
    assert state["credits"] == [500.0]
    assert again["credits"] == [500.0]


def test_upgrade_grants_only_the_credit_difference(lab):
    """Pro mensal → Business anual (o que o portal faz): concede 60.000 − 1.500, uma vez."""

    async def scenario():
        await lab.subscribe("pro")
        await lab.wait_for(lambda s: s["plan"] == "pro")
        sub = await lab.subscription()
        await stripe_swap(lab, sub, "business-anual")
        return await lab.wait_for(lambda s: s["plan"] == "business-anual")

    state = run(scenario())
    assert state["credits"] == [1500.0, 58500.0]
    notes = [note for source, _, note in state["lots"] if source == "plan_cycle"]
    assert any("Pro → Business Anual" in (note or "") for note in notes)


def test_scheduled_downgrade_applies_at_renewal_and_keeps_old_credits(lab):
    """Pro anual → Starter mensal: nada muda antes do fim do ciclo; depois só entra o ciclo novo."""

    async def scenario():
        await lab.subscribe("pro-anual")
        await lab.wait_for(lambda s: s["plan"] == "pro-anual")
        sub = await lab.subscription()
        end = sub["items"]["data"][0]["current_period_end"]
        await schedule_downgrade(lab, sub, "pro-anual", "starter")
        await lab.advance_to(end - 3 * DAY)
        before = await lab.wait_for(lambda s: s["plan"] == "pro-anual", timeout=30)
        await lab.advance_to(end + 3 * 3600)
        after = await lab.wait_for(lambda s: s["plan"] == "starter", timeout=180)
        return before, after

    before, after = run(scenario())
    assert before["credits"] == [18000.0]
    assert after["credits"] == [500.0, 18000.0]


def test_cancel_at_period_end_keeps_plan_until_the_end(lab):
    async def scenario():
        await lab.subscribe("starter")
        await lab.wait_for(lambda s: s["plan"] == "starter")
        sub = await lab.subscription()
        end = sub["items"]["data"][0]["current_period_end"]
        from services.billing import stripe_client

        await stripe_client._request("POST", f"/subscriptions/{lab.subscription_id}", {"cancel_at": end})
        await lab.advance_to(end - 3 * DAY)
        before = await lab.wait_for(lambda s: s["plan"] == "starter", timeout=30)
        await lab.advance_to(end + 3 * 3600)
        after = await lab.wait_for(lambda s: s["plan"] is None, timeout=180)
        return before, after

    before, after = run(scenario())
    assert before["status"] == "active"
    assert after["status"] == "canceled"
    assert after["credits"] == [500.0]  # cancelar não remove créditos já concedidos


def test_failed_renewal_keeps_plan_and_recovers_without_double_credit(lab):
    async def scenario():
        from services.billing import stripe_client

        await lab.subscribe("starter")
        await lab.wait_for(lambda s: s["plan"] == "starter")
        sub = await lab.subscription()
        end = sub["items"]["data"][0]["current_period_end"]
        broken = await stripe_client._request(
            "POST", "/payment_methods/pm_card_chargeCustomerFail/attach", {"customer": lab.customer_id}
        )
        await stripe_client._request("POST", f"/customers/{lab.customer_id}", {
            "invoice_settings": {"default_payment_method": broken["id"]}})
        await lab.advance_to(end + 3 * 3600)
        failed = await lab.wait_for(lambda s: s["status"] == "past_due", timeout=180)
        good = await stripe_client._request(
            "POST", "/payment_methods/pm_card_visa/attach", {"customer": lab.customer_id}
        )
        await stripe_client._request("POST", f"/customers/{lab.customer_id}", {
            "invoice_settings": {"default_payment_method": good["id"]}})
        invoices = await stripe_client._request(
            "GET", "/invoices", params={"customer": lab.customer_id, "status": "open", "limit": 5}
        )
        for invoice in invoices["data"]:
            await stripe_client._request("POST", f"/invoices/{invoice['id']}/pay")
        recovered = await lab.wait_for(lambda s: s["status"] == "active" and len(s["credits"]) == 2, timeout=120)
        return failed, recovered

    failed, recovered = run(scenario())
    assert failed["plan"] == "starter"  # past_due mantém o plano
    assert failed["credits"] == [500.0]
    assert recovered["credits"] == [500.0, 500.0]  # só o ciclo renovado, uma vez


# -- Ações que o portal do Stripe faz ----------------------------------------------


async def stripe_swap(lab, sub, plan_code):
    from services.billing import stripe_client

    item = sub["items"]["data"][0]
    await stripe_client._request("POST", f"/subscriptions/{lab.subscription_id}", {
        "items": [{"id": item["id"], "price": lab.prices[plan_code]}],
        "proration_behavior": "always_invoice",
    })


async def schedule_downgrade(lab, sub, current_code, next_code):
    from services.billing import stripe_client

    meta = {"owner_id": str(lab.owner), "plan_code": current_code}
    schedule = await stripe_client._request(
        "POST", "/subscription_schedules", {"from_subscription": lab.subscription_id}
    )
    phase = schedule["phases"][0]
    await stripe_client._request("POST", f"/subscription_schedules/{schedule['id']}", {
        "end_behavior": "release",
        "phases": [
            {"start_date": phase["start_date"], "end_date": phase["end_date"],
             "items": [{"price": lab.prices[current_code]}], "metadata": meta},
            {"items": [{"price": lab.prices[next_code]}], "metadata": meta},
        ],
    })
