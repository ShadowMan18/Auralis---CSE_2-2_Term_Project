from functools import wraps
from flask import g, jsonify
from flask_jwt_extended import get_jwt_identity, jwt_required

from database.db import get_db_connection, run_with_db_retry
from database.models import User


def admin_required(fn):
    """Require a valid JWT belonging to an existing 'admin' user."""

    @wraps(fn)
    @jwt_required()
    def wrapper(*args, **kwargs):
        identity = get_jwt_identity()
        try:
            user_id = int(identity)
        except (TypeError, ValueError):
            return jsonify({'error': 'Forbidden: Administrator privileges required'}), 403

        def _check():
            with get_db_connection() as db:
                user = db.get(User, user_id)
                if not user or user.user_type != 'admin':
                    return None
                return user.user_id

        admin_user_id = run_with_db_retry(_check)
        if admin_user_id is None:
            return jsonify({'error': 'Forbidden: Administrator privileges required'}), 403

        g.current_admin_id = admin_user_id
        return fn(*args, **kwargs)

    return wrapper
