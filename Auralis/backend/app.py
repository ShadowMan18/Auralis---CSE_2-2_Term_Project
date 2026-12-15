from flask import Flask, jsonify
from dotenv import load_dotenv
from flask_cors import CORS
from flask_jwt_extended import JWTManager
import logging
import os
import sys
from api_limiter import limiter

load_dotenv()

logging.basicConfig(
    level=logging.INFO,
    format='%(asctime)s [%(levelname)s] %(message)s',
    stream=sys.stdout
)

app = Flask(__name__)

origins = [
    origin.strip()
    for origin in os.environ.get('FRONTEND_URLS', '').split(',')
    if origin.strip()
]

CORS(app, resources={
    r'/*': {
        'origins': origins,   
        'methods': ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS'],
        'allow_headers': ['Content-Type', 'Authorization', 'X-CSRF-TOKEN'],
        'expose_headers': ['Content-Type', 'Authorization'],
        'supports_credentials': True
    }
})

app.config['JWT_SECRET_KEY'] = os.environ.get('JWT_SECRET')
app.config['JWT_ACCESS_TOKEN_EXPIRES'] = int(os.environ.get('JWT_ACCESS_TOKEN_EXPIRES'))
app.config['JWT_REFRESH_TOKEN_EXPIRES'] = int(os.environ.get('JWT_REFRESH_TOKEN_EXPIRES'))
app.config['JWT_TOKEN_LOCATION'] = ['headers']
app.config['JWT_COOKIE_SECURE'] = True              
app.config['JWT_COOKIE_CSRF_PROTECT'] = True
app.config['JWT_COOKIE_SAMESITE'] = 'None'
jwt = JWTManager(app)

limiter.init_app(app)

@app.errorhandler(429)
def ratelimit_handler(e):
    return jsonify({'error': 'Too many requests, please try again later'}), 429

#=== import blueprints here ===#
from auth_service.routes import auth
# from cloud_service.routes.s3 import cloud
# from cloud_service.routes.cloudinary import cloud       # choose the cloud provider (use aliasing if both needed)
from processor.routes import processor
from processor.services import processor as processor_service
from admin_service.routes.library_routes import admin_library_bp
from admin_service.routes.pann_routes import admin_pann_bp

#=== register blueprints here ===#
app.register_blueprint(auth.auth_bp)
# app.register_blueprint(cloud.cloud_bp)
app.register_blueprint(processor.processor_bp)
app.register_blueprint(admin_library_bp)
app.register_blueprint(admin_pann_bp)

# Load AudioMatcher index and PANN MappingConfig once at app startup (skip parent reloader process)
_is_debug = os.environ.get('DEBUG', 'false').lower() == 'true'
_is_reloader_parent = _is_debug and os.environ.get('WERKZEUG_RUN_MAIN') != 'true'
if os.environ.get('AURALIS_SKIP_STARTUP_LOAD', '').lower() != 'true' and not _is_reloader_parent:
    processor_service.init_runtime_caches()

@app.get('/health')
@limiter.exempt
def health():
    return jsonify({'status': 'ok'}), 200

@app.route('/')
def home():
    return jsonify({'message': 'This is backend'})

if __name__ == '__main__':
    app.run(
        host = '0.0.0.0', 
        port = os.environ.get('PORT'), 
        debug = os.environ.get('DEBUG', 'false').lower() == 'true'
    )