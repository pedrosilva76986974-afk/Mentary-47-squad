# Publicar o Mentary na web

O Mentary não tem login. Por isso ele **nunca** deve ficar aberto direto na internet: quem tivesse o link poderia ver, editar e apagar questões, avaliações e dados de alunos.

A saída sem criar login no app é fechar o acesso *por fora*. O app continua escutando só em `127.0.0.1` e um "porteiro" na mesma máquina cuida do HTTPS e de quem pode entrar. Há dois caminhos:

| | Tailscale (recomendado) | Cloudflare Tunnel + Access |
|---|---|---|
| Quem acessa | Só aparelhos que você colocar na sua rede Tailscale | Quem entrar com um e-mail da lista que você autoriza |
| Para o resto da internet | O site não existe | Vê uma tela de entrada da Cloudflare |
| O que cada pessoa instala | O app Tailscale (computador ou celular) | Nada, só o navegador |
| Precisa de domínio próprio | Não (usa `nome.seu-tailnet.ts.net`) | Sim, um domínio na Cloudflare |
| Bom para | Você e uma equipe pequena, teste com professores | Muita gente, ou quem não pode instalar nada |

Os dois dão HTTPS automático. **Não abra a porta 3000 no firewall nem no roteador** em nenhum dos casos.

---

## 1. Preparar o servidor (vale para os dois caminhos)

**Máquina:** Linux (Ubuntu 24.04, por exemplo) com Docker. Para a IA e o OCR, conte com pelo menos 16 GB de RAM; com GPU NVIDIA a classificação fica bem mais rápida. Uma VPS barata de 2 GB não aguenta.

1. Instale o Docker e o Ollama:

   ```sh
   curl -fsSL https://get.docker.com | sh
   curl -fsSL https://ollama.com/install.sh | sh
   ollama pull qwen3.5:2b
   ```

   O container do app fala com o Ollama do próprio servidor (`host.docker.internal:11434`). Para isso o Ollama precisa escutar na interface do Docker: em `systemctl edit ollama`, coloque `Environment="OLLAMA_HOST=0.0.0.0"` e confira que a porta 11434 **não** está liberada no firewall da nuvem (`ufw deny 11434` se usar ufw).

2. Copie o projeto e crie o `.env` a partir do `.env.example`:

   ```sh
   git clone <repositório> mentary && cd mentary
   cp .env.example .env
   ```

   No `.env`, troque pelo menos:
   - `POSTGRES_PASSWORD`: uma senha longa e aleatória (`openssl rand -base64 32`).
   - `MENTARY_HTTPS=true`
   - `MENTARY_ALLOWED_HOSTS`: o endereço pelo qual as pessoas vão abrir o site (passo 2A ou 2B). Sem isso a API recusa os pedidos com "Endereço não reconhecido".
   - `MENTARY_UPLOADS_PER_HOUR`: quantos documentos o servidor aceita por hora, somando todo mundo (padrão 60).

   O `.env` fica só no servidor. Não mande para o Git nem por mensagem.

3. Suba banco, app e backup:

   ```sh
   docker compose --profile app --profile server up -d --build
   docker compose ps
   ```

   O app fica em `http://127.0.0.1:3000`, visível só dentro do servidor. Teste com `curl http://127.0.0.1:3000/health`.

## 2A. Tailscale (recomendado)

1. Crie uma conta em tailscale.com e instale no servidor:

   ```sh
   curl -fsSL https://tailscale.com/install.sh | sh
   sudo tailscale up
   ```

2. No painel do Tailscale, ative **MagicDNS** e **HTTPS Certificates** (DNS → HTTPS).

3. Publique o app só dentro da sua rede Tailscale, com HTTPS:

   ```sh
   sudo tailscale serve --bg 3000
   tailscale serve status
   ```

   O comando mostra o endereço, algo como `https://mentary.tail1234.ts.net`. Coloque esse nome no `.env` e recrie o app:

   ```sh
   # .env
   MENTARY_ALLOWED_HOSTS=mentary.tail1234.ts.net
   ```

   ```sh
   docker compose --profile app --profile server up -d
   ```

4. Para cada pessoa que vai usar: convide pelo painel do Tailscale (Users → Invite). Ela instala o app Tailscale, entra com a conta convidada e abre o endereço no navegador.

   Use `tailscale serve`, **não** `tailscale funnel`: o funnel publica para a internet inteira.

Para tirar o acesso de alguém, remova a pessoa ou o aparelho no painel.

## 2B. Cloudflare Tunnel + Access

Precisa de um domínio gerenciado pela Cloudflare (ex.: `mentary.suaescola.com.br`).

1. **Primeiro a portaria.** No painel Cloudflare Zero Trust → Access → Applications → Add → Self-hosted:
   - Domínio: `mentary.suaescola.com.br`.
   - Policy: *Allow*, regra *Emails* com a lista de quem pode entrar (ou *Emails ending in* `@suaescola.com.br`).
   - Login method: *One-time PIN* (a pessoa recebe um código por e-mail).

   Faça isso **antes** do túnel. Túnel sem Access deixa o Mentary aberto para qualquer um.

2. Crie o túnel em Zero Trust → Networks → Tunnels → Create tunnel (Cloudflared). Copie o comando de instalação que o painel mostra e rode no servidor.

3. Em *Public Hostname* do túnel: `mentary.suaescola.com.br` → serviço `http://localhost:3000`.

4. No `.env`: `MENTARY_ALLOWED_HOSTS=mentary.suaescola.com.br` e recrie o app (`docker compose --profile app --profile server up -d`).

5. Teste numa janela anônima: tem que aparecer a tela da Cloudflare pedindo o e-mail antes do Mentary.

## 3. Backup

O serviço `mentary-backup` (perfil `server`) faz uma cópia do banco e dos arquivos enviados a cada `BACKUP_INTERVAL_HOURS` horas (padrão 24) em `BACKUP_DIR` (padrão `./backups`) e apaga as com mais de `BACKUP_KEEP_DAYS` dias (padrão 14).

- Ver se está rodando: `docker logs mentary-backup`.
- Cada backup é uma pasta `backups/mentary-AAAAMMDD-HHMM` com `banco.dump` e `uploads.tar.gz`.
- Backup no mesmo disco não protege de o servidor sumir. Copie a pasta `backups/` para fora de vez em quando (outro computador, Google Drive, um bucket).

Restaurar (substitui o banco e os uploads atuais):

```sh
docker compose --profile app stop app
sh deploy/restaurar-backup.sh backups/mentary-20261211-0300
docker compose --profile app start app
```

## 4. Dados de alunos (LGPD)

As telas de Prática do aluno, Desempenho e Escolas guardam dados de estudantes, em geral menores de idade.

- Dê acesso só a quem precisa (lista do Tailscale ou do Cloudflare Access).
- Prefira um servidor no Brasil, ou confira com a escola se pode ser fora.
- Combine com a escola quem é responsável pelos dados e por quanto tempo ficam guardados.
- Quando alguém sair da equipe, tire o acesso no mesmo dia.

## 5. Conferência antes de divulgar o link

- [ ] Porta 3000 e 11434 fechadas no firewall da nuvem (só SSH aberto).
- [ ] Abrindo o endereço de um aparelho **fora** da lista, o Mentary não aparece.
- [ ] O endereço abre com cadeado (HTTPS).
- [ ] `docker logs mentary-backup` mostra "backup salvo".
- [ ] Testei restaurar um backup pelo menos uma vez.
- [ ] `POSTGRES_PASSWORD` não é a do exemplo.
