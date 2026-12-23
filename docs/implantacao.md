**English** | [Português](implantacao.pt-BR.md)

# Deploying for a customer (checklist)

Everything stays in the customer's accounts. Turn on **two-step verification** on every account created (Google, Supabase, GitHub, Cloudflare).

The app is in Portuguese, so button and menu names are quoted as they appear.

## 1. Google account

- [ ] Create or confirm a Google account dedicated to the business. Turn on two-step verification.

## 2. Supabase

- [ ] Create the account at supabase.com (signing in with the business's Google account) and a project in the São Paulo region. Keep the database password **with the customer**.
- [ ] In the **SQL Editor**, run, in this order, `supabase/migrations/0001_init.sql`, `0002_link_publico.sql`, `0003_backup_drive.sql`, `0004_link_seguranca.sql`, `0005_servico_no_link.sql`, `0006_pessoas.sql`, `0007_link_equipe.sql`, `0008_backup_sem_link.sql`, `0009_limpeza.sql`, `0010_preco.sql`, `0011_varios_servicos.sql` (all in `supabase/migrations/`) and `supabase/seed.sql`. (Existing project: run only the missing migrations, in order. 0006 goes **before** publishing the app version with staff; see "Updating to the version with staff" below.)
- [ ] In **Authentication → Users → Add user → Create new user**, create the owner with the email `<username>@dono.agenda` (for example `joao@dono.agenda`), a password of **8 or more characters** and **Auto Confirm User** checked. In the app, the owner signs in with the username (`joao`) and password. That email never receives messages: if the owner forgets the password, change it here in the dashboard.
- [ ] Copy that user's **User UID** and run in the SQL Editor:
      `insert into donos (user_id) values ('<User UID>');`
      Without this the app shows "Esta conta não tem acesso a esta agenda." (this account has no access).
- [ ] In **Authentication → Sign In / Providers**, **turn off "Allow new users to sign up"**. Only the owner gets in.
- [ ] No SMTP, email template or Google login needed: sign-in is by username and password.
- [ ] Note the **Project URL** and the **anon / publishable** key (Project Settings → API). **Never** use the `service_role` key on the site.

## 3. GitHub

- [ ] Create the customer's account and generate a repository from the template repository (**Use this template**).

## 4. Cloudflare Pages

- [ ] Before the first delivery: confirm in the free plan's terms that commercial use is allowed.
- [ ] Create the account, **Workers & Pages → Create → Pages → Connect to Git**, choose the customer's repository.
- [ ] Build command `npm run build`, output `dist`, variable `NODE_VERSION` = `22` or newer.
- [ ] Environment variables: `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_NOME_NEGOCIO` (business name).

## 5. Initial setup (in the app)

- [ ] Sign in with the owner's username and password. In **Ajustes** (settings): business name, **business WhatsApp**, working hours, days off, **slot duration**, **how many days the link shows**, messages (free slots with `{link}`, reminder and cancellation).
- [ ] In **Ajustes → Serviços** (services), register the services with each duration (the link asks for the service when any is active).
- [ ] At the top of the Agenda, tap **Copiar link** (copy link) and send it to the owner to share.

## 5b. Automatic backup (Google Drive)

- [ ] In the app, under **Ajustes → Backup**, tap **Gerar chave de backup** (generate backup key) and copy the key (shown only once).
- [ ] At **script.google.com**, signed in with the **business's Google account**, create a project called "Backup da Agenda".
- [ ] Copy into the project the files from the repository's `apps-script/` folder:
  - `logica.js`, in one script file;
  - `Backup.gs`, in another script file;
  - the contents of `appsscript.json`, after enabling "Show 'appsscript.json' manifest file" in the project settings.
- [ ] At the top of `Backup.gs`, fill in `SUPABASE_URL` and `SUPABASE_ANON_KEY` (the public key; **never** `service_role`).
- [ ] In **Project Settings → Script properties**, add the property `CHAVE_BACKUP` with the key from the app. It does not go in the code.
- [ ] Select the **instalar** function and click **Run**. Authorize with the business's account. If "Google hasn't verified this app" appears, click "Advanced" → "Go to Backup da Agenda": the script belongs to the business itself.
- [ ] Check in Drive the folder **Backups da Agenda** with the spreadsheet `Backup Agenda YYYY-MM-DD` and the file `backup-agenda-YYYY-MM-DD.json`, and in the app, under Ajustes, **Último backup** (last backup) with the current date.
- [ ] If you ever generate a new key in the app, replace the value of the `CHAVE_BACKUP` property (the old one stops working immediately).
- [ ] When authorizing, Google asks for access to the whole Drive: Apps Script's `DriveApp` does not work with restricted access (`drive.file`). The script only touches the "Backups da Agenda" folder; preferably use a Google account just for the business.
- Note: the script's weekly access to Supabase may help keep the free plan from pausing, but that is not guaranteed. The reactivation step in the manual still applies.

## 5c. Updating to the version with staff (project already live)

- [ ] In the **SQL Editor**, run `supabase/migrations/0006_pessoas.sql`. It creates "Pessoa 1", unnamed, who performs all services and gets all existing appointments and extra slots.
- [ ] Only then publish the new site (merge into `main`). With a single person, the schedule and link look the same as before.
- [ ] In the Apps Script project, replace the contents of `logica.js` with the one in the repository's `apps-script/` folder. The backup gains the **Pessoas** tab and the **Pessoa** column in appointments. No need to run `instalar` again.
- [ ] Check in Ajustes the **Pessoas** (staff) section with "Pessoa 1". If the business has more people, register each one and mark the services they perform.

## 5d. Updating to the version with the staff link

- [ ] In the **SQL Editor**, run `supabase/migrations/0007_link_equipe.sql` **before** publishing the app (the person panel reads the new columns).
- [ ] Publish the site. Nothing changes for those who do not generate a link.
- [ ] Check: in Ajustes → Pessoas → a person → **Criar link** (create link), open the link in a private tab and see their customers for today and tomorrow.
- [ ] Also run `supabase/migrations/0008_backup_sem_link.sql` (any time): the Drive backup stops including the link codes. Backups do not restore links; after restoring, create them again in Ajustes.

## 5e. Automatic cleanup

- [ ] In the **SQL Editor**, run `supabase/migrations/0009_limpeza.sql`.
- [ ] In **Database → Extensions**, enable the `pg_cron` extension.
- [ ] In the **SQL Editor**, run `supabase/cron/limpeza.sql`.
- [ ] Check the job is scheduled:
      `select jobname, schedule, command from cron.job;`
- [ ] **Warning:** only enable `pg_cron` and schedule the cleanup **after** the new site is live (the old site does not expect appointments with a deleted customer and breaks).

## 6. Test on the customer's iPhone

- [ ] **Per-IP limit on the real project** (once per project). With a free slot from the link, call the function sending forged IPs:
      ```bash
      curl -s "$VITE_SUPABASE_URL/rest/v1/rpc/agendar_publico" -H "apikey: $VITE_SUPABASE_ANON_KEY" \
        -H "Content-Type: application/json" -H "X-Forwarded-For: 6.6.6.6" -H "X-Real-IP: 6.6.6.6" \
        -d '{"nome":"Teste IP","telefone":"11900000000","inicio":"<a free slot in ISO format>"}'
      ```
      In the SQL Editor, `select ip from tentativas_publicas order by id desc limit 1;` must show your connection's **real IP**, not `6.6.6.6`. (Sending a forged `CF-Connecting-IP` makes Cloudflare refuse the request with "error code: 1000", as expected.) Repeat 3 more times with different slots: the fourth response must be `"erro": "limite"`. Then delete the appointments, the "Teste IP" customer and the attempts. Verified on the test project on 2026-11-11.
- [ ] Open the **booking link** on someone else's phone (no login) and book a test slot; check it appears in the schedule as "pelo link" (via link).
- [ ] Open the link in Safari → **Add to Home Screen** → open from the icon.
- [ ] Sign in to the installed app with username and password, book a slot, generate free slots and send a reminder.
- [ ] Make a backup and **test restoring** it in a test project:
      `SUPABASE_DB_URL='postgresql://…' SUPABASE_CA_CERT=prod-ca-2021.crt npx tsx scripts/restore.ts backup.json`
      (download the CA certificate at Project Settings → Database → SSL Configuration)
- [ ] Agree to open the app after a few days to check the login is still active.

## 7. Handover

- [ ] Hand over `docs/manual-cliente.md` (one page).
- [ ] Record the scope approval in writing (keep the conversation).
