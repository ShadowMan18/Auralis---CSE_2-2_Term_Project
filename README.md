# Auralis

Auralis is a web application with a React/TypeScript frontend and a Flask backend. The backend provides authentication and audio-processing APIs; the frontend contains the application UI.

## Project structure

- `Auralis/frontend/` — React, TypeScript, and Vite application.
- `Auralis/backend/` — Flask API, authentication, database models, and audio-processing services.

## Requirements

- Node.js and npm
- Python 3
- A configured backend environment and database for running the full application

## Set up the backend

```powershell
cd Auralis/backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
```

Configure the backend's required environment variables and database connection in a local `.env` file before starting the API:

```powershell
python app.py
```

Keep `.env` files and credentials private; do not commit secrets.

## Run the frontend

```powershell
cd Auralis/frontend
npm install
npm run dev
```

Vite prints the local development URL when the server starts. Other available frontend commands are `npm run build` and `npm run lint`.

## Generate a password hash

The backend uses Werkzeug's `generate_password_hash()` when users sign up and `check_password_hash()` when they log in. To generate a compatible hash locally, run this from `Auralis/backend`:

```powershell
python auth_service\hash_password.py
```

Enter the password at the prompt. Input is hidden, and the generated hash is printed to the terminal. The utility uses Werkzeug's default password-hashing method, matching the backend's signup code. Treat the resulting hash as sensitive data.
