const portMessage = "PORT deve ser um número inteiro entre 1 e 65535.";
export function startupPort(value: string | undefined): number {
  if (value === undefined) return 3000;
  if (!/^\d+$/.test(value.trim()) || Number(value) < 1 || Number(value) > 65535)
    throw new RangeError(portMessage);
  return Number(value);
}
export function startupErrorMessage(error: unknown): string {
  if (error instanceof RangeError && error.message === portMessage) return portMessage;
  const codes = new Set<string>();
  function visit(value: unknown, depth = 0) {
    if (depth > 4 || !value || typeof value !== "object") return;
    const item = value as { code?: unknown; cause?: unknown; errors?: unknown[] };
    if (typeof item.code === "string") codes.add(item.code);
    visit(item.cause, depth + 1);
    if (Array.isArray(item.errors)) item.errors.forEach((child) => visit(child, depth + 1));
  }
  visit(error);
  if (codes.has("EADDRINUSE"))
    return "A porta configurada já está em uso. Encerre a outra instância do backend antes de iniciar novamente.";
  if (codes.has("28P01"))
    return "O PostgreSQL recusou o usuário ou a senha. Confira DATABASE_URL no arquivo .env.";
  if (codes.has("3D000"))
    return "O banco configurado não existe no PostgreSQL. Confira o nome do banco em DATABASE_URL.";
  if (codes.has("ECONNREFUSED") || codes.has("ETIMEDOUT") || codes.has("ENOTFOUND"))
    return "Não foi possível conectar ao PostgreSQL. Inicie o banco, confira DATABASE_URL e reinicie o backend. A API ainda não está disponível.";
  if (codes.has("EACCES") || codes.has("EPERM"))
    return "Permissão negada ao iniciar. Confira o acesso aos arquivos, ao banco e à porta configurada.";
  if (codes.has("ENOENT"))
    return "Falta um arquivo necessário à inicialização. Confira os arquivos do projeto e as migrações do banco.";
  return "Não foi possível iniciar o backend. Confira o PostgreSQL, os arquivos do projeto e a configuração do .env.";
}
