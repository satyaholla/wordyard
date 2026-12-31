# Putting Wordyard online

The game will run on Cloudflare's servers (Workers, Durable Objects, and a D1 database). Your laptop only uploads it, so the game stays online when the laptop is closed.

Steps marked **You** need your accounts. Claude Code can do the ones marked **Claude**.

## 1. Connect to Cloudflare

- [ ] **You:** create a Cloudflare account. The free plan should be enough for playing with friends.
- [ ] **You:** run `npx wrangler login` in this folder (in Claude Code, type `! npx wrangler login`). It opens your browser and asks you to let this laptop upload to your account. It doesn't put anything online.

## 2. Create the real database

- [ ] **Claude:** run `npx wrangler d1 create wordyard`.
- [ ] **Claude:** in `wrangler.jsonc`, replace the all-zeros `database_id` with the ID that command prints.
- [ ] **Claude:** run `npx wrangler d1 migrations apply DB --remote` to create the tables.

## 3. Deploy

- [ ] **Claude:** run `npm run wordlists`, then `npx wrangler deploy`. This uploads the game and prints its public URL, like `https://wordyard.<your-subdomain>.workers.dev`.

The site will open at this point, but nobody can play until sign-in is added.

If you want a custom domain, set it up now, because the redirect address in step 4 has to match it.

## 4. Add sign-in

This is the only missing code. Google is the suggested option.

- [ ] **You:** in Google Cloud Console, set up the OAuth consent screen.
- [ ] **You:** create an OAuth client of type "Web application" with this redirect URI: `https://<your URL>/api/auth/google/callback`
- [ ] **You:** publish the consent screen, so friends aren't limited to a test-user list.
- [ ] **Claude:** write the sign-in and callback routes, and the button on the login page.
- [ ] **You:** run these in your own terminal and paste each value when asked. Don't put the secret in a chat or commit it to git.

      npx wrangler secret put GOOGLE_CLIENT_ID
      npx wrangler secret put GOOGLE_CLIENT_SECRET

## 5. Redeploy and test

- [ ] **Claude:** run `npx wrangler deploy` again.
- [ ] **You:** play a full game from two accounts on different devices. Include a reconnect and a clock running out.

## Updating the game later

Run `npm run wordlists`, then `npx wrangler deploy`. If there are new files in `migrations/`, run `npx wrangler d1 migrations apply DB --remote` first.

You can also connect the GitHub repo in the Cloudflare dashboard to deploy on every push to `main`. The build there must run `npm run wordlists`, because the generated word lists aren't in git.

## Watch out for

- **Never set `DEV_LOGIN` on the live site.** It lets anyone sign in as any player by typing their name.
- **Word lists:** deploying from your computer uploads every list in `wordlists/`. NWL and Collins are proprietary, so check their licensing before using them on a public site. To leave one out, move its file out of `wordlists/` and run `npm run wordlists` before you deploy. A build from GitHub only has ENABLE (public domain), because git ignores that folder.
