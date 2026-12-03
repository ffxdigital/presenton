"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Check,
  Copy,
  Lock,
  LogOut,
  Mail,
  Sparkles,
  UserMinus,
  UserRound,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useBilling } from "@/hooks/useBilling";
import { formatCredits } from "@/lib/billing";
import { getApiUrl } from "@/utils/api";

type Profile = {
  id: string;
  username: string;
  email: string | null;
  role: "admin" | "user";
};

async function call(path: string, method: string, body?: unknown): Promise<string | null> {
  try {
    const response = await fetch(getApiUrl(path), {
      method,
      credentials: "include",
      headers: body ? { "Content-Type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
    if (response.ok) return null;
    const data = await response.json().catch(() => null);
    const detail = data?.detail;
    return typeof detail === "string" ? detail : "Não foi possível concluir a ação.";
  } catch {
    return "Sem conexão com o servidor.";
  }
}

function Row({
  icon: Icon,
  title,
  description,
  action,
}: {
  icon: React.ElementType;
  title: string;
  description: string;
  action: React.ReactNode;
}) {
  return (
    <div className="flex items-center gap-4 p-5">
      <Icon className="h-5 w-5 shrink-0 text-[#9A9AA5]" aria-hidden="true" />
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold text-[#1F1D2A]">{title}</p>
        <p className="text-xs text-[#6B6B6B]">{description}</p>
      </div>
      {action}
    </div>
  );
}

export default function PerfilPage() {
  const router = useRouter();
  const { billing } = useBilling();
  const [profile, setProfile] = useState<Profile | null>(null);
  const [email, setEmail] = useState("");
  const [copied, setCopied] = useState(false);
  const [notice, setNotice] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [dialog, setDialog] = useState<"password" | "delete" | null>(null);
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [dialogError, setDialogError] = useState<string | null>(null);

  useEffect(() => {
    fetch(getApiUrl("/api/v1/profile"), { credentials: "include" })
      .then((response) => (response.ok ? response.json() : null))
      .then((data: Profile | null) => {
        setProfile(data);
        setEmail(data?.email ?? "");
      })
      .catch(() => setProfile(null));
  }, []);

  if (!profile) {
    return <div className="p-10 font-syne text-sm text-[#6B6B6B]">Carregando…</div>;
  }

  const hasBilling = Boolean(billing && billing.enabled && !billing.unlimited);
  const planName = hasBilling && billing && billing.enabled && !billing.unlimited ? billing.plan?.name ?? "Sem plano" : null;
  const balance = hasBilling && billing && billing.enabled && !billing.unlimited ? Math.max(billing.balance, 0) : null;
  const canEditEmail = profile.email !== null;
  const emailChanged = canEditEmail && email.trim().toLowerCase() !== (profile.email ?? "");

  const flash = (kind: "ok" | "error", text: string) => setNotice({ kind, text });

  const copyId = async () => {
    try {
      await navigator.clipboard.writeText(profile.id);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      flash("error", "Não foi possível copiar.");
    }
  };

  const saveEmail = async () => {
    setBusy(true);
    const failure = await call("/api/v1/profile", "PATCH", { email });
    setBusy(false);
    if (failure) return flash("error", failure);
    setProfile({ ...profile, email: email.trim().toLowerCase() });
    flash("ok", "E-mail atualizado.");
  };

  const logoutOthers = async () => {
    setBusy(true);
    const failure = await call("/api/v1/profile/logout-others", "POST");
    setBusy(false);
    flash(failure ? "error" : "ok", failure ?? "Os outros dispositivos foram desconectados.");
  };

  const closeDialog = () => {
    setDialog(null);
    setCurrent("");
    setNext("");
    setDialogError(null);
  };

  const submitPassword = async () => {
    setBusy(true);
    setDialogError(null);
    const failure = await call("/api/v1/profile/password", "POST", {
      current_password: current,
      new_password: next,
    });
    setBusy(false);
    if (failure) return setDialogError(failure);
    closeDialog();
    flash("ok", "Senha alterada. Os outros dispositivos foram desconectados.");
  };

  const submitDelete = async () => {
    setBusy(true);
    setDialogError(null);
    const failure = await call("/api/v1/profile/delete", "POST", { password: current });
    setBusy(false);
    if (failure) return setDialogError(failure);
    router.replace("/");
    router.refresh();
  };

  const outline = "rounded-full border-[#E1E1E5] bg-white text-[#2C2B37] hover:bg-[#F3F3F6]";

  return (
    <main className="mx-auto max-w-3xl space-y-8 px-6 py-8 font-syne">
      <header className="flex flex-wrap items-center gap-4">
        <h1 className="text-3xl font-bold text-[#1F1D2A]">Perfil</h1>
        {balance !== null ? (
          <span className="inline-flex items-center gap-1.5 rounded-full border border-[#E1E1E5] bg-white px-3 py-1 text-xs font-semibold text-[#2C2B37]">
            <Sparkles className="h-3.5 w-3.5 text-brand-blue" aria-hidden="true" />
            {formatCredits(balance)} créditos
          </span>
        ) : null}
      </header>

      {notice ? (
        <p
          role="status"
          className={`rounded-xl border px-4 py-3 text-sm ${
            notice.kind === "ok"
              ? "border-green-200 bg-green-50 text-green-800"
              : "border-red-200 bg-red-50 text-red-700"
          }`}
        >
          {notice.text}
        </p>
      ) : null}

      <Card accent="blue" className="overflow-hidden p-0">
        <div className="relative h-32 bg-gradient-to-r from-brand-blue to-[#5CC8FF]">
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 flex items-center justify-center text-7xl font-black tracking-[0.3em] text-white/15"
          >
            RAINHA
          </span>
        </div>
        <div className="flex flex-wrap items-end gap-4 px-6 pb-6">
          <span className="-mt-10 flex h-20 w-20 items-center justify-center rounded-full border-4 border-white bg-brand-blue text-3xl font-bold text-white">
            {(profile.username[0] ?? "?").toUpperCase()}
          </span>
          <div className="min-w-0 flex-1 space-y-1 pt-3">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="truncate text-xl font-semibold text-[#1F1D2A]">{profile.username}</h2>
              <span className="rounded-full bg-[#F3F3F6] px-2.5 py-0.5 text-xs font-medium text-[#2C2B37]">
                {profile.role === "admin" ? "Administrador" : planName ?? "Usuário"}
              </span>
            </div>
            {profile.email ? (
              <p className="flex items-center gap-1.5 text-sm text-[#6B6B6B]">
                <Mail className="h-3.5 w-3.5" aria-hidden="true" /> {profile.email}
              </p>
            ) : null}
            <p className="flex items-center gap-1.5 text-xs text-[#6B6B6B]">
              ID do usuário: <span className="font-mono">{profile.id.slice(0, 8)}…</span>
              <button
                type="button"
                onClick={copyId}
                aria-label="Copiar ID do usuário"
                className="rounded p-1 hover:bg-[#F3F3F6]"
              >
                {copied ? <Check className="h-3.5 w-3.5 text-green-600" /> : <Copy className="h-3.5 w-3.5" />}
              </button>
            </p>
          </div>
          {hasBilling ? (
            <Button asChild className="rounded-full bg-brand-blue text-white hover:bg-brand-blue/90">
              <Link href="/plano">Ver planos</Link>
            </Button>
          ) : null}
        </div>
      </Card>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold text-[#1F1D2A]">Informações</h2>
        <Card className="space-y-4 p-5">
          <div className="flex items-center gap-3">
            <UserRound className="h-5 w-5 text-[#9A9AA5]" aria-hidden="true" />
            <p className="text-sm font-medium text-[#1F1D2A]">Seus dados de acesso.</p>
          </div>
          <label className="block space-y-1.5 text-xs font-medium text-[#6B6B6B]">
            Usuário
            <Input value={profile.username} disabled readOnly className="h-10 bg-[#F8F8FA] text-[#6B6B6B]" />
          </label>
          {canEditEmail ? (
            <div className="space-y-2">
              <label className="block space-y-1.5 text-xs font-medium text-[#6B6B6B]">
                E-mail
                <Input
                  type="email"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  className="h-10"
                />
              </label>
              <Button
                onClick={saveEmail}
                disabled={busy || !emailChanged}
                className="rounded-full bg-brand-blue text-white hover:bg-brand-blue/90"
              >
                Salvar e-mail
              </Button>
            </div>
          ) : (
            <p className="text-xs text-[#6B6B6B]">Esta conta não usa e-mail para acesso.</p>
          )}
        </Card>
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold text-[#1F1D2A]">Conta</h2>
        <Card className="divide-y divide-[#EDEEEF] p-0">
          <Row
            icon={LogOut}
            title="Sair dos outros dispositivos"
            description="Encerra as sessões abertas em outros navegadores e aparelhos."
            action={
              <Button variant="outline" disabled={busy} onClick={logoutOthers} className={outline}>
                Sair
              </Button>
            }
          />
          {profile.role !== "admin" ? (
            <Row
              icon={Lock}
              title="Segurança"
              description="Gerencie como você entra na sua conta."
              action={
                <Button variant="outline" onClick={() => setDialog("password")} className={outline}>
                  Alterar senha
                </Button>
              }
            />
          ) : null}
          {profile.role !== "admin" ? (
            <Row
              icon={UserMinus}
              title="Excluir conta"
              description="Remove a conta e os seus dados de forma permanente."
              action={
                <Button
                  variant="outline"
                  onClick={() => setDialog("delete")}
                  className="rounded-full border-red-200 bg-white text-red-600 hover:bg-red-50"
                >
                  Excluir
                </Button>
              }
            />
          ) : null}
        </Card>
      </section>

      <Dialog open={dialog !== null} onOpenChange={(open) => (open ? null : closeDialog())}>
        <DialogContent className="font-syne">
          <DialogHeader>
            <DialogTitle>{dialog === "delete" ? "Excluir conta" : "Alterar senha"}</DialogTitle>
            <DialogDescription>
              {dialog === "delete"
                ? "Esta ação é permanente: apresentações, arquivos e créditos serão apagados. Confirme com a sua senha."
                : "Informe a senha atual e escolha uma nova, com pelo menos 8 caracteres."}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <Input
              type="password"
              autoComplete="current-password"
              placeholder={dialog === "delete" ? "Sua senha" : "Senha atual"}
              value={current}
              onChange={(event) => setCurrent(event.target.value)}
              className="h-10"
            />
            {dialog === "password" ? (
              <Input
                type="password"
                autoComplete="new-password"
                placeholder="Nova senha"
                value={next}
                onChange={(event) => setNext(event.target.value)}
                className="h-10"
              />
            ) : null}
            {dialogError ? <p className="text-sm text-red-600">{dialogError}</p> : null}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={closeDialog} className={outline}>
              Cancelar
            </Button>
            {dialog === "delete" ? (
              <Button
                onClick={submitDelete}
                disabled={busy || !current}
                className="rounded-full bg-red-600 text-white hover:bg-red-700"
              >
                Excluir definitivamente
              </Button>
            ) : (
              <Button
                onClick={submitPassword}
                disabled={busy || !current || next.length < 8}
                className="rounded-full bg-brand-blue text-white hover:bg-brand-blue/90"
              >
                Alterar senha
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </main>
  );
}
