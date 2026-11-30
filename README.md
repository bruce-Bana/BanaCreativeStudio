# Bana Creative Studio

A responsive Flask + SQLite website and studio management workspace.

The application source is packaged in `bana_creative_studio.zip` for the first bootstrap commit. The repository's **Expand source archive** workflow automatically extracts it into the repository root and commits the normal project files.

## Features
- Public website: home, services, portfolio, about, contact and journal.
- Studio workspace: dashboard, inquiries, projects, invoices, expenses, users, services, portfolio, posts, settings and reports.
- Client accounts: registration, project requests, project progress, invoices and messages.
- SQLite persistence for a single web instance.
- CSRF protection, password hashing, secure session-cookie settings, login throttling and safe post-login redirects.

## Local setup
1. Install Python 3.10+.
2. Run `python -m venv .venv` and activate it.
3. Run `pip install -r requirements.txt`.
4. Create the first administrator with `flask --app app create-admin`.
5. Run `python app.py`, then visit http://127.0.0.1:5000.

No default administrator password is shipped.

## Deployment
A Render Blueprint file (`render.yaml`) is included. Create a Render Blueprint from this repository. It configures Gunicorn, HTTPS cookie settings, a generated secret key and a persistent disk for the SQLite database. After deployment, open the Render Shell and run `flask --app app create-admin`.

SQLite is intended for a single web instance. Move to PostgreSQL before scaling to multiple instances. Back up the persistent database regularly.
