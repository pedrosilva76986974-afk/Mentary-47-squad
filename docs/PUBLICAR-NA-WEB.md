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
| Custo | Grátis (dá para rodar no seu próprio PC) | Grátis até 50 pessoas, mas precisa de domínio (~R$ 40/ano) |

Os dois dão HTTPS automático. **Não abra a porta 3000 no firewall nem no roteador** em nenhum dos casos.

---

## Jeito grátis: no seu PC com Windows + Tailscale

O Mentary roda no seu computador, como já roda hoje, e o Tailscale deixa só os professores que você convidar abrirem pelo navegador, com HTTPS. Não precisa de servidor nem de domínio, e o plano pessoal do Tailscale é grátis (confira o limite de pessoas atual em tailscale.com/pricing).

O único combinado: **o Mentary só fica no ar enquanto o PC estiver ligado, acordado e com o script rodando.**

### Uma vez só

1. **Instale o Tailscale** em tailscale.com/download (Windows), abra e entre com sua conta (Google, Microsoft ou GitHub).

2. **Ligue o HTTPS no painel** (login.tailscale.com/admin/dns): ative **MagicDNS** e, mais abaixo, **HTTPS Certificates**.

3. **Descubra o endereço do seu PC.** No PowerShell:

   ```powershell
   tailscale status --self --peers=false
   ```

   No painel (aba Machines) aparece o nome completo, algo como `meu-pc.tail1234.ts.net`. Se quiser um nome mais bonito, renomeie a máquina para `mentary` no painel (Machines → ⋯ → Edit machine name).

4. **Ajuste o `.env`** da raiz do projeto (troque pelo seu endereço):

   ```ini
   MENTARY_ALLOWED_HOSTS=mentary.tail1234.ts.net
   MENTARY_HTTPS=true
   MENTARY_UPLOADS_PER_HOUR=60
   MENTARY_UPLOADS_DIR=./src/backend/uploads
   ```

   `MENTARY_HOST` continua `127.0.0.1`: quem fala com a internet é o Tailscale, não o Mentary.

5. **Publique a porta 3000 só na sua rede Tailscale** (PowerShell como administrador):

   ```powershell
   tailscale serve --bg 3000
   ```

   ```powershell
   tailscale serve status
   ```

   Isso fica salvo e volta sozinho quando o PC reinicia. Use `serve`, **nunca** `funnel`: o funnel abre para a internet inteira.

6. **Impeça o PC de dormir** enquanto estiver na tomada (Configurações → Sistema → Energia → Suspensão: Nunca), senão o site cai quando a tela apagar.

### Toda vez que for deixar no ar

1. Abra o **Docker Desktop** e o **Ollama**.
2. Pare o `npm run dev` se estiver rodando (ele usa a mesma porta 3000).
3. Na pasta do projeto, rode:

   ```powershell
   powershell -ExecutionPolicy Bypass -File deploy\iniciar-publicado.ps1
   ```

   O script sobe o banco e o backup, compila a interface e a API e inicia o Mentary. Deixe a janela aberta; fechar a janela tira o Mentary do ar. Quando o código não mudou, acrescente `-SemCompilar` para subir mais rápido.

4. Confira no seu próprio navegador: `https://mentary.tail1234.ts.net` tem que abrir com cadeado.

### Convidar os professores

1. No painel do Tailscale: **Users → Invite users**, coloque o e-mail de cada um.
2. Cada professor instala o Tailscale (computador ou celular), entra com o e-mail convidado e abre `https://mentary.tail1234.ts.net`.
3. Quem não estiver convidado não consegue nem achar o site.
4. Para tirar o acesso de alguém: **Users → ⋯ → Remove user** no painel.

### Se algo der errado

| Sintoma | O que fazer |
|---|---|
| "Endereço não reconhecido" | O nome em `MENTARY_ALLOWED_HOSTS` não bate com o endereço aberto. Corrija o `.env` e rode o script de novo. |
| "Pedido recusado: ele veio de outro site" ao salvar | Mesmo caso acima: o endereço `.ts.net` precisa estar em `MENTARY_ALLOWED_HOSTS`. |
| O site não abre para o professor | Ele está logado no Tailscale com o e-mail convidado? O seu PC está ligado e com a janela do script aberta? |
| Erro de porta 3000 em uso | Tem um `npm run dev` ou outro Mentary aberto. Feche e rode o script de novo. |
| Classificação não anda | O Ollama está aberto? |

### Backup

O script já liga o backup automático (uma cópia por dia em `backups/`, guardando 14 dias). Detalhes e como restaurar na parte 3. Rodando no Windows, a restauração dos arquivos é só descompactar o `uploads.tar.gz` dentro de `src/backend/uploads` com o Mentary parado:

```powershell
tar -xzf backups\mentary-AAAAMMDD-HHMM\uploads.tar.gz -C src\backend\uploads
```

O banco volta com a primeira linha do `deploy/restaurar-backup.sh` (o `pg_restore`), rodada no Git Bash.

---

As partes abaixo são para quem for usar um servidor alugado em vez do próprio PC.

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
