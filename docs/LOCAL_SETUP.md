# Local Setup Guide

## Prerequisites

- **Node.js**: >= 20.0.0
- **npm**: >= 10.0.0
- **Python**: >= 3.9 (3.11+ recommended for production)

## macOS / Linux (zsh / bash)

```bash
cp .env.example frontend/.env.local
npm install
npm run build:packages
npm run dev
```

In a second terminal for the FastAPI backend:

```bash
pip install -r backend/requirements.txt
PYTHONPATH=backend python3 -m uvicorn app.main:app --reload --host 0.0.0.0 --port 8000
```

## Windows CMD

```cmd
copy .env.example frontend\.env.local
npm install
npm run build:packages
npm run dev
```

In a second Windows CMD window:

```cmd
pip install -r backend\requirements.txt
set PYTHONPATH=backend
python -m uvicorn app.main:app --reload --host 0.0.0.0 --port 8000
```

## Open in Browser

- Terminal Dashboard: `http://localhost:3000`
- FastAPI Health Check: `http://localhost:8000/api/health`
