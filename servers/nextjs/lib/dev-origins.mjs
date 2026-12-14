// Hosts que podem carregar os recursos de desenvolvimento do Next.js (/_next/*).
// Além do loopback, libera o host de PRESENTON_PUBLIC_URL, para que o app aberto
// de outra máquina da rede (ex.: http://192.168.1.25:5001) consiga hidratar.
const LOOPBACK_ORIGINS = ["127.0.0.1", "localhost"];

export function resolveAllowedDevOrigins(env = process.env) {
  const origins = [...LOOPBACK_ORIGINS];
  const publicUrl = (env.PRESENTON_PUBLIC_URL || "").trim();
  if (publicUrl) {
    try {
      const { hostname } = new URL(publicUrl);
      if (hostname && !origins.includes(hostname)) origins.push(hostname);
    } catch {
      // URL inválida: mantém só o loopback.
    }
  }
  return origins;
}
