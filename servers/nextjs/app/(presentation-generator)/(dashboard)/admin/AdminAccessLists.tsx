"use client";

import {
  AlertCircle,
  Copy,
  Eye,
  EyeOff,
  Loader2,
  LockKeyhole,
  MoreHorizontal,
  Trash2,
} from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { AdminUser, ApiKey } from "./admin-types";
import styles from "./AdminAccessLists.module.css";

import { Button } from "@/components/ui/button";
type ListStateProps = {
  total: number;
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  onClearFilters: () => void;
};

type UsersListProps = ListStateProps & {
  users: AdminUser[];
  busy: boolean;
  onResetPassword: (user: AdminUser) => void;
  onDeleteUser: (user: AdminUser) => void;
};

type APIKeysListProps = ListStateProps & {
  apiKeys: ApiKey[];
  users: AdminUser[];
  busy: string | null;
  tokens: Record<string, string>;
  visibleKeys: Set<string>;
  onReveal: (id: string) => void;
  onCopy: (id: string) => void;
  onRevoke: (apiKey: ApiKey) => void;
};

function formatDate(value?: string | null) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleDateString("pt-BR", {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

function initials(username: string) {
  return username.replace(/[^\p{L}\p{N}]/gu, "").slice(0, 2).toUpperCase() || "?";
}

function LoadError({ error, onRetry }: { error: string; onRetry: () => void }) {
  return (
    <div className={styles.loadError} role="alert">
      <AlertCircle aria-hidden="true" size={16} />
      <p>{error}</p>
      <Button variant="outline" size="sm" type="button" onClick={onRetry}>Tentar novamente</Button>
    </div>
  );
}

function EmptyList({
  noun,
  filtered,
  onClearFilters,
}: {
  noun: "users" | "API keys";
  filtered: boolean;
  onClearFilters: () => void;
}) {
  return (
    <div className={styles.empty}>
      <h3>
        {filtered
          ? noun === "users"
            ? "Nenhum usuário corresponde aos filtros"
            : "Nenhuma chave de API corresponde aos filtros"
          : noun === "users"
            ? "Nenhum usuário ainda"
            : "Nenhuma chave de API ainda"}
      </h3>
      <p>
        {filtered
          ? "Tente outra busca ou limpe os filtros para ver todos os resultados."
          : noun === "users"
            ? "Adicione um usuário para dar a ele seu próprio espaço de trabalho privado na Rainha do PPT."
            : "Gere uma chave para conectar uma API REST ou um cliente MCP ao espaço de trabalho de um usuário."}
      </p>
      {filtered && <Button variant="outline" size="sm" type="button" onClick={onClearFilters}>Limpar filtros</Button>}
    </div>
  );
}

function SkeletonRows({ columns }: { columns: number }) {
  return (
    <>
      {[0, 1, 2, 3].map((row) => (
        <tr key={row} aria-hidden="true" className={styles.skeletonRow}>
          {Array.from({ length: columns }, (_, column) => (
            <td key={column}><span className={styles.skeleton} /></td>
          ))}
        </tr>
      ))}
    </>
  );
}

export function UsersList({
  users,
  total,
  loading,
  error,
  busy,
  onRetry,
  onResetPassword,
  onDeleteUser,
  onClearFilters,
}: UsersListProps) {
  return (
    <div className={styles.list} aria-busy={loading}>
      {error && <LoadError error={error} onRetry={onRetry} />}
      {loading && users.length === 0 && <span className={styles.srOnly} role="status">Carregando usuários</span>}
      <table className={`${styles.table} ${styles.usersTable}`} aria-label="Contas de usuário" role="table">
        <colgroup><col /><col className={styles.roleColumn} /><col className={styles.dateColumn} /><col className={styles.userActionColumn} /></colgroup>
        <thead role="rowgroup">
          <tr role="row">
            <th scope="col" role="columnheader">Usuário</th>
            <th scope="col" role="columnheader">Perfil</th>
            <th scope="col" role="columnheader" className={styles.dateHeading}>Criado em</th>
            <th scope="col" role="columnheader" className={styles.actionHeading}><span className={styles.srOnly}>Ações</span></th>
          </tr>
        </thead>
        <tbody role="rowgroup">
          {loading && users.length === 0 ? <SkeletonRows columns={4} /> : users.map((user) => {
            const role = user.role === "admin" ? "Administrador" : "Usuário";
            const created = formatDate(user.created_at);
            return (
              <tr key={user.id} role="row">
                <td role="cell" className={styles.identityCell}>
                  <div className={styles.identity}>
                    <span aria-hidden="true" className={styles.avatar}>{initials(user.username)}</span>
                    <div className={styles.identityText}>
                      <span className={styles.name} title={user.username}>{user.username}</span>
                      <span className={styles.mobileMeta}>{role} · Criado em {created}</span>
                    </div>
                  </div>
                </td>
                <td role="cell" className={styles.secondaryCell}>
                  <span className={user.role === "admin" ? styles.adminRole : styles.userRole}>{role}</span>
                </td>
                <td role="cell" className={`${styles.secondaryCell} ${styles.date}`}>{created}</td>
                <td role="cell" className={styles.actionsCell}>
                  {user.role === "user" ? (
                    <DropdownMenu modal={false}>
                      <DropdownMenuTrigger asChild>
                        <Button variant="outline" size="icon" type="button" data-admin-action-user={user.id} aria-label={`Ações para ${user.username}`} disabled={busy}>
                          <MoreHorizontal size={18} aria-hidden="true" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end" className={styles.menu}>
                        <DropdownMenuItem className={styles.menuItem} onSelect={() => onResetPassword(user)}>
                          <LockKeyhole size={15} aria-hidden="true" /> Redefinir senha
                        </DropdownMenuItem>
                        <DropdownMenuItem className={`${styles.menuItem} ${styles.destructiveMenuItem}`} onSelect={() => onDeleteUser(user)}>
                          <Trash2 size={15} aria-hidden="true" /> Excluir usuário
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  ) : (
                    <span className={styles.protected} title="Contas de administrador não podem ser excluídas ou redefinidas aqui">
                      <LockKeyhole size={13} aria-hidden="true" />
                      <span>Protegida</span>
                    </span>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {!loading && !error && users.length === 0 && <EmptyList noun="users" filtered={total > 0} onClearFilters={onClearFilters} />}
      {!loading && users.length > 0 && <p className={styles.resultCount}>Exibindo {users.length} de {total} {total === 1 ? "usuário" : "usuários"}</p>}
    </div>
  );
}

export function APIKeysList({
  apiKeys,
  users,
  total,
  loading,
  error,
  busy,
  tokens,
  visibleKeys,
  onRetry,
  onReveal,
  onCopy,
  onRevoke,
  onClearFilters,
}: APIKeysListProps) {
  const now = Date.now();
  return (
    <div className={styles.list} aria-busy={loading}>
      {error && <LoadError error={error} onRetry={onRetry} />}
      {loading && apiKeys.length === 0 && <span className={styles.srOnly} role="status">Carregando chaves de API</span>}
      <table className={`${styles.table} ${styles.keysTable}`} aria-label="Chaves de API" role="table">
        <colgroup><col /><col className={styles.ownerColumn} /><col className={styles.keyDateColumn} /><col className={styles.keyDateColumn} /><col className={styles.keyActionColumn} /></colgroup>
        <thead role="rowgroup">
          <tr role="row">
            <th scope="col" role="columnheader">Chave</th>
            <th scope="col" role="columnheader">Usuário</th>
            <th scope="col" role="columnheader" className={styles.dateHeading}>Expira em</th>
            <th scope="col" role="columnheader" className={styles.dateHeading}>Último uso</th>
            <th scope="col" role="columnheader" className={styles.actionHeading}><span className={styles.srOnly}>Ações</span></th>
          </tr>
        </thead>
        <tbody role="rowgroup">
          {loading && apiKeys.length === 0 ? <SkeletonRows columns={5} /> : apiKeys.map((apiKey) => {
            const visible = visibleKeys.has(apiKey.id);
            const token = tokens[apiKey.id];
            const owner = users.find((user) => user.id === apiKey.user_id)?.username ?? apiKey.user_id;
            const expired = new Date(apiKey.expires_at).getTime() <= now;
            const expires = formatDate(apiKey.expires_at);
            const lastUsed = apiKey.last_used_at ? formatDate(apiKey.last_used_at) : "Nunca usada";
            const revealing = busy === `reveal-api-key:${apiKey.id}`;
            return (
              <tr key={apiKey.id} role="row">
                <td role="cell" className={styles.identityCell}>
                  <div className={styles.identityText}>
                    <div className={styles.keyNameLine}>
                      <span className={styles.name} title={apiKey.label}>{apiKey.label}</span>
                      <span className={expired ? styles.expired : styles.active}>{expired ? "Expirada" : "Ativa"}</span>
                    </div>
                    <code className={styles.token}>{visible && token ? token : `sk-presenton-••••••••${apiKey.id.slice(-4)}`}</code>
                    <span className={styles.mobileMeta}>{owner} · Expira em {expires} · {apiKey.last_used_at ? `Último uso ${lastUsed}` : lastUsed}</span>
                  </div>
                </td>
                <td role="cell" className={`${styles.secondaryCell} ${styles.owner}`} title={owner}>{owner}</td>
                <td role="cell" className={`${styles.secondaryCell} ${styles.date}`}>{expires}</td>
                <td role="cell" className={`${styles.secondaryCell} ${styles.date}`}>{lastUsed}</td>
                <td role="cell" className={styles.actionsCell}>
                  <div className={styles.keyActions}>
                    <Button variant="outline" size="icon" type="button" aria-label={`${visible ? "Ocultar" : "Mostrar"} chave de API ${apiKey.label}`} title={`${visible ? "Ocultar" : "Mostrar"} chave de API`} onClick={() => onReveal(apiKey.id)} disabled={busy !== null}>
                      {revealing ? <Loader2 size={16} className={styles.spinner} aria-hidden="true" /> : visible ? <EyeOff size={16} aria-hidden="true" /> : <Eye size={16} aria-hidden="true" />}
                    </Button>
                    <Button variant="outline" size="icon" type="button" aria-label={`Copiar chave de API ${apiKey.label}`} title="Copiar chave de API" onClick={() => onCopy(apiKey.id)} disabled={busy !== null}>
                      <Copy size={16} aria-hidden="true" />
                    </Button>
                    <DropdownMenu modal={false}>
                      <DropdownMenuTrigger asChild>
                        <Button variant="outline" size="icon" type="button" data-admin-action-key={apiKey.id} aria-label={`Ações da chave de API ${apiKey.label}`} disabled={busy !== null}>
                          <MoreHorizontal size={18} aria-hidden="true" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end" className={styles.menu}>
                        <DropdownMenuItem className={`${styles.menuItem} ${styles.destructiveMenuItem}`} onSelect={() => onRevoke(apiKey)}>
                          <Trash2 size={15} aria-hidden="true" /> Revogar chave
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {!loading && !error && apiKeys.length === 0 && <EmptyList noun="API keys" filtered={total > 0} onClearFilters={onClearFilters} />}
      {!loading && apiKeys.length > 0 && <p className={styles.resultCount}>Exibindo {apiKeys.length} de {total} {total === 1 ? "chave de API" : "chaves de API"}</p>}
    </div>
  );
}
