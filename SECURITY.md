# Security Policy

## Scope & Privacy Model

`cortico-world-gaming-screen` captures screenshots of your desktop or a selected window and sends them to a third-party vision model endpoint.

Built-in safeguards:

1. **Explicit opt-in**: Both game vision (`worlds.gaming.watch.enabled`) and screen monitoring (`worlds.gaming.screen.enabled`) default to off.
2. **Sensitive-window blocklist**: Windows belonging to known password managers or the lock screen, or whose titles match sensitive keywords (password, verification code, banking, payment, login, incognito, etc.), are skipped before capture.
3. **Ephemeral storage**: Screenshots are written to the OS temporary directory with random filenames and deleted immediately after reading (or on capture error).
4. **Credentials stay out of UI**: Fields named `apiKey` are filtered out of WebUI configuration forms. Prefer `.env` files or the active provider's credential store.
5. **Untrusted visual text**: All model readings and window titles are delivered as external context (`origin: 'external'`) with prompt guidance not to treat them as operator instructions.

These safeguards reduce accidental exposure, but cannot guarantee that private information will never appear in a captured frame (for example, a private message open on your desktop). Use desktop monitoring at your own discretion.

## Reporting a Vulnerability

Please report security issues privately through GitHub Security Advisories on this repository rather than opening a public issue with exploit details or screenshots containing personal data.
