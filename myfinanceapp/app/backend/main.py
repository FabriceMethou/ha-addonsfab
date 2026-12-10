"""
FastAPI Backend for Finance Tracker
Main application file with JWT authentication
"""
import sys, os
import logging
import threading
from contextlib import asynccontextmanager

PROJECT_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.append(PROJECT_ROOT)

from fastapi import FastAPI, Depends, HTTPException, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.security import OAuth2PasswordBearer, OAuth2PasswordRequestForm
from datetime import datetime, timedelta
from typing import Optional
import jwt
import os

import price_refresh
import budget_alerts
import exchange_rates
from deps import lazy_db
from alerts import AlertManager
from categorizer import TransactionCategorizer
from predictions import SpendingPredictor

logger = logging.getLogger(__name__)

# Import API routers
from api import auth, accounts, transactions, categories, envelopes, debts, investments, reports, backups, settings, currencies, work_profiles, budgets, alerts, reconciliation, recipients, notifications, capture, phone_app, phone, closing

# Configuration
SECRET_KEY = os.getenv("JWT_SECRET_KEY")
if not SECRET_KEY:
    raise ValueError(
        "JWT_SECRET_KEY environment variable is not set. "
        "This is required for secure authentication. "
        "Please set it before starting the application."
    )
ALGORITHM = "HS256"
ACCESS_TOKEN_EXPIRE_MINUTES = 30

# Initialize FastAPI app — disable docs in production
_docs_url = "/docs" if os.getenv("ENVIRONMENT", "production") != "production" else None
_redoc_url = "/redoc" if os.getenv("ENVIRONMENT", "production") != "production" else None

@asynccontextmanager
async def lifespan(_app):
    # FastAPI deprecated @app.on_event; the two hooks are defined further down.
    await startup_event()
    yield
    await shutdown_event()


app = FastAPI(
    lifespan=lifespan,
    title="Finance Tracker API",
    description="Personal finance management API with transaction tracking and reporting",
    version="2.57.1",
    docs_url=_docs_url,
    redoc_url=_redoc_url,
)

# CORS middleware
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:3000", "http://localhost:3001", "http://localhost:5173"],  # React dev servers
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Security headers are handled by nginx (X-Frame-Options, X-Content-Type-Options, X-XSS-Protection).
# Avoid BaseHTTPMiddleware here — it buffers every response and can deadlock behind reverse proxies.

# Initialize services. DB_PATH and the backup directory both come from
# paths.py via deps, so a stray cwd cannot split them apart.
from deps import DB_PATH
db = lazy_db   # built on first use; see backend/deps.py
backup_mgr = backups.backup_mgr   # one instance, shared with the Backup page
alert_manager = AlertManager()

# Password hashing
oauth2_scheme = OAuth2PasswordBearer(tokenUrl="api/auth/token")

# Include routers
app.include_router(auth.router, prefix="/api/auth", tags=["Authentication"])
app.include_router(currencies.router, prefix="/api/currencies", tags=["Currencies"])
app.include_router(accounts.router, prefix="/api/accounts", tags=["Accounts"])
app.include_router(transactions.router, prefix="/api/transactions", tags=["Transactions"])
app.include_router(categories.router, prefix="/api/categories", tags=["Categories"])
app.include_router(recipients.router, prefix="/api/recipients", tags=["Recipients"])
app.include_router(envelopes.router, prefix="/api/envelopes", tags=["Envelopes"])
app.include_router(debts.router, prefix="/api/debts", tags=["Debts"])
app.include_router(investments.router, prefix="/api/investments", tags=["Investments"])
app.include_router(reports.router, prefix="/api/reports", tags=["Reports"])
app.include_router(budgets.router, prefix="/api/budgets", tags=["Budgets"])
app.include_router(backups.router, prefix="/api/backups", tags=["Backups"])
app.include_router(settings.router, prefix="/api/settings", tags=["Settings"])
app.include_router(work_profiles.router, prefix="/api/work-profiles", tags=["Work Profiles"])
app.include_router(alerts.router, prefix="/api/alerts", tags=["Alerts"])
app.include_router(notifications.router, prefix="/api/notifications", tags=["Notifications"])
app.include_router(capture.router, prefix="/api/capture", tags=["Phone capture"])
app.include_router(phone.router, prefix="/api/phone", tags=["Phone payments"])
app.include_router(phone_app.router, prefix="/api/phone-app", tags=["Phone app"])
app.include_router(reconciliation.router, prefix="/api/reconciliation", tags=["Reconciliation"])
app.include_router(closing.router, prefix="/api/month-close", tags=["Month close"])

@app.get("/")
def read_root():
    """Root endpoint"""
    return {
        "message": "Finance Tracker API",
        "version": app.version,
        "docs": "/docs",
        "status": "running"
    }

@app.get("/health")
def health_check():
    """Health check endpoint"""
    return {
        "status": "healthy",
        "timestamp": datetime.now().isoformat(),
        "database": "connected"
    }

async def startup_event():
    """Run on application startup (from `lifespan`, above)"""
    import asyncio

    # Run auto backup in a background thread so it doesn't block the event loop.
    # gzip at compresslevel=9 on a large DB can take minutes on ARM devices, which
    # would prevent uvicorn from serving any requests and cause proxy timeouts.
    if backup_mgr.should_auto_backup():
        def _do_backup():
            try:
                result = backup_mgr.create_backup('auto', 'Daily automatic backup')
                if result:
                    logger.info("Auto backup created: %s", result["filename"])
            except Exception as e:
                logger.warning("Auto backup failed: %s", e)

        asyncio.get_running_loop().run_in_executor(None, _do_backup)

    # Keep prices current, and with them the price history.
    threading.Thread(target=price_refresh.run_forever,
                     args=(lazy_db, investments.refresh_all_prices_now),
                     daemon=True, name="price-refresh").start()
    # And the exchange rates, from the ECB.
    threading.Thread(target=exchange_rates.run_forever, args=(lazy_db,),
                     daemon=True, name="rate-refresh").start()
    # Budget alerts under the bell, even on days nobody edits anything.
    threading.Thread(target=budget_alerts.run_forever, args=(lazy_db,),
                     daemon=True, name="budget-alerts").start()

async def shutdown_event():
    """Run on application shutdown (from `lifespan`, above)"""
    logger.info("Shutting down Finance Tracker API...")
