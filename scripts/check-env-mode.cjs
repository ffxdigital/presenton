#!/usr/bin/env node
// Recusa misturar ambientes: produção só aceita chaves live do Stripe, homologação
// local só aceita chaves de teste. Uso: node scripts/check-env-mode.cjs <local|production> <arquivo.env>
const fs = require("node:fs");

function parseEnv(text) {
  const env = {};
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq < 1) continue;
    let value = line.slice(eq + 1).trim();
    if (/^(['"]).*\1$/.test(value)) value = value.slice(1, -1);
    env[line.slice(0, eq).trim()] = value;
  }
  return env;
}

const RULES = {
  local: { SECRET: ["sk_test_", "rk_test_"], PUBLISHABLE: "pk_test_", other: "live" },
  production: { SECRET: ["sk_live_", "rk_live_"], PUBLISHABLE: "pk_live_", other: "teste" },
};

function checkEnvMode(mode, env) {
  const rule = RULES[mode];
  if (!rule) return [`modo desconhecido: ${mode} (use local ou production)`];
  const errors = [];
  const secret = (env.STRIPE_SECRET_KEY || "").trim();
  const publishable = (env.STRIPE_PUBLISHABLE_KEY || "").trim();
  if (secret && !rule.SECRET.some((prefix) => secret.startsWith(prefix))) {
    errors.push(`STRIPE_SECRET_KEY deve começar com ${rule.SECRET.join(" ou ")} em ${mode} (chave ${rule.other} recusada)`);
  }
  if (publishable && !publishable.startsWith(rule.PUBLISHABLE)) {
    errors.push(`STRIPE_PUBLISHABLE_KEY deve começar com ${rule.PUBLISHABLE} em ${mode} (chave ${rule.other} recusada)`);
  }
  if (mode === "production" && /^(localhost|127\.0\.0\.1|mailpit)$/.test((env.SMTP_HOST || "").trim())) {
    errors.push("SMTP_HOST de captura local não pode ir para produção");
  }
  return errors;
}

module.exports = { parseEnv, checkEnvMode };

if (require.main === module) {
  const [mode, file] = process.argv.slice(2);
  if (!mode || !file) {
    console.error("uso: check-env-mode.cjs <local|production> <arquivo.env>");
    process.exit(2);
  }
  if (!fs.existsSync(file)) {
    console.error(`arquivo não encontrado: ${file}`);
    process.exit(2);
  }
  const errors = checkEnvMode(mode, parseEnv(fs.readFileSync(file, "utf8")));
  if (errors.length) {
    for (const e of errors) console.error(`[env ${mode}] ${e}`);
    process.exit(1);
  }
  console.log(`[env ${mode}] ok: ${file}`);
}
