import eventlet
eventlet.monkey_patch()

from flask import Flask, render_template, redirect, url_for, request
from flask_login import (
    LoginManager, login_user, login_required,
    logout_user, current_user
)
from flask_sqlalchemy import SQLAlchemy
from flask_socketio import SocketIO, join_room, emit
from werkzeug.security import generate_password_hash, check_password_hash

# -------------------- APP --------------------

app = Flask(__name__)
app.config['SECRET_KEY'] = 'super-secret-key'
app.config['SQLALCHEMY_DATABASE_URI'] = 'sqlite:///chat.db'
app.config['SQLALCHEMY_TRACK_MODIFICATIONS'] = False

db = SQLAlchemy(app)

socketio = SocketIO(
    app,
    cors_allowed_origins="*",
    async_mode='eventlet',
    logger=False,
    engineio_logger=False
)

login_manager = LoginManager(app)
login_manager.login_view = 'login'

# -------------------- MODELS --------------------

class User(db.Model):
    id = db.Column(db.Integer, primary_key=True)
    username = db.Column(db.String(100), unique=True, nullable=False)
    password = db.Column(db.String(200), nullable=False)

    def get_id(self):
        return str(self.id)

# -------------------- LOGIN --------------------

@login_manager.user_loader
def load_user(user_id):
    return User.query.get(int(user_id))

# -------------------- SOCKET STORAGE --------------------
# sid -> user_id
connected_users = {}

# -------------------- SOCKET EVENTS --------------------

@socketio.on('connect')
def handle_connect():
    if not current_user.is_authenticated:
        return

    user_id = current_user.id
    sid = request.sid

    connected_users[sid] = user_id
    join_room(f'user_{user_id}')

    emit(
        'user_online',
        {'user_id': user_id},
        broadcast=True,
        include_self=False
    )

@socketio.on('disconnect')
def handle_disconnect():
    sid = request.sid
    user_id = connected_users.pop(sid, None)

    if user_id:
        emit(
            'user_offline',
            {'user_id': user_id},
            broadcast=True
        )

@socketio.on('private_message')
def handle_private_message(data):
    if not current_user.is_authenticated:
        return

    receiver_id = data.get('receiver_id')
    message = data.get('message')

    emit(
        'new_message',
        {
            'sender_id': current_user.id,
            'message': message
        },
        room=f'user_{receiver_id}'
    )

# -------------------- ROUTES --------------------

@app.route('/')
@login_required
def index():
    users = User.query.filter(User.id != current_user.id).all()
    return render_template('index.html', users=users)

@app.route('/login', methods=['GET', 'POST'])
def login():
    if request.method == 'POST':
        user = User.query.filter_by(username=request.form['username']).first()
        if user and check_password_hash(user.password, request.form['password']):
            login_user(user)
            return redirect(url_for('index'))
    return render_template('login.html')

@app.route('/register', methods=['GET', 'POST'])
def register():
    if request.method == 'POST':
        hashed = generate_password_hash(request.form['password'])
        user = User(
            username=request.form['username'],
            password=hashed
        )
        db.session.add(user)
        db.session.commit()
        return redirect(url_for('login'))
    return render_template('register.html')

@app.route('/logout')
@login_required
def logout():
    logout_user()
    return redirect(url_for('login'))

# -------------------- RUN --------------------

if __name__ == '__main__':
    with app.app_context():
        db.create_all()

    socketio.run(app, host='0.0.0.0', port=5000)
