# Security

## How accounts stay safe

- **API keys:** 256 random bits, shown once. The database keeps only a SHA-256 hash, so a leaked copy contains no working keys. Passwords need a slow hash because people choose guessable ones; random keys don't.
- **Signing in with GitHub:** the app asks for no permissions and keeps only the person's GitHub ID and username. A `state` value ties each sign-in to the browser that started it, and PKCE makes a stolen code useless.
- **Sessions:** a random token in a cookie that scripts can't read. It is also stored as a hash, so signing out ends the session on the server at once. That is why it isn't a JWT.
- **Forged requests:** cookies are `SameSite=Lax`, and changes are refused unless the browser says they come from the website.
- **One address:** the browser reaches these endpoints through the website (`/api/auth`, `/api/dashboard`), because browsers block cookies from other domains.
- **Limits:** 5 active keys and 60 images a minute per account, whichever key is used. The key limit holds even when requests arrive at the same moment.

## How image addresses are fetched safely

Fetching an address chosen by a user is risky. The server can reach places outsiders can't, such as its own Redis or the hosting provider's internal pages. This attack is called server-side request forgery (SSRF).

- **Only public addresses:** the domain is looked up and every address it returns must be public. This checks the final numeric address, so disguises such as `http://2130706433` don't work.
- **No second lookup:** the connection goes to exactly the addresses that were checked, so a domain can't pass the check and then switch to an internal one (DNS rebinding).
- **Redirects get the full check again,** up to 3 of them.
- **Limits:** only `http` and `https` on standard ports, 10 MB counted as it arrives, 10 seconds in total, and 5 downloads at a time.
- **One answer for everything unreachable:** blocked, unknown and unresponsive addresses give the same error, so nobody can use it to map the internal network. The real reason is only logged.

The download happens before the job is created, so a bad address costs nothing.
