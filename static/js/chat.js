class SalamChat {
    constructor() {
        this.socket = io();
        this.currentChat = null;
        this.setupEventListeners();
        this.loadChats();
    }

    setupEventListeners() {
        // Socket events
        this.socket.on('connect', this.handleSocketConnect.bind(this));
        this.socket.on('new_message', this.handleNewMessage.bind(this));
        this.socket.on('incoming_call', this.handleIncomingCall.bind(this));
        this.socket.on('user_joined_call', this.handleUserJoinedCall.bind(this));
        this.socket.on('user_left_call', this.handleUserLeftCall.bind(this));

        // UI events
        document.getElementById('btn-send').addEventListener('click', this.sendMessage.bind(this));
        document.getElementById('message-text').addEventListener('keypress', this.handleKeyPress.bind(this));
        document.getElementById('btn-attach').addEventListener('click', this.triggerFileInput.bind(this));
        document.getElementById('file-input').addEventListener('change', this.handleFileUpload.bind(this));
        document.getElementById('btn-video-call').addEventListener('click', this.startVideoCall.bind(this));
        document.getElementById('btn-voice-call').addEventListener('click', this.startVoiceCall.bind(this));
        
        // Modal events
        document.getElementById('create-chat').addEventListener('click', this.showCreateChatModal.bind(this));
        document.getElementById('create-chat-btn').addEventListener('click', this.createChat.bind(this));
        document.querySelectorAll('.close').forEach(close => {
            close.addEventListener('click', this.closeModals.bind(this));
        });

        // Call events
        document.getElementById('accept-call').addEventListener('click', this.acceptCall.bind(this));
        document.getElementById('decline-call').addEventListener('click', this.declineCall.bind(this));

        // Close modal when clicking outside
        window.addEventListener('click', this.handleOutsideClick.bind(this));
    }

    async handleSocketConnect() {
        console.log('Connected to SalamChat server');
        Utils.showNotification('Подключено к чату', 'success');
    }

    async loadChats() {
        try {
            const response = await fetch('/api/chats');
            if (!response.ok) throw new Error('Network error');
            
            const chats = await response.json();
            this.renderChatList(chats);
        } catch (error) {
            console.error('Error loading chats:', error);
            Utils.showNotification('Ошибка загрузки чатов', 'error');
        }
    }

    renderChatList(chats) {
        const chatList = document.getElementById('chat-list');
        chatList.innerHTML = '';

        if (chats.length === 0) {
            chatList.innerHTML = `
                <div class="no-chats">
                    <i class="fas fa-comments"></i>
                    <p>Нет чатов</p>
                    <p>Создайте новый чат чтобы начать общение</p>
                </div>
            `;
            return;
        }

        chats.forEach(chat => {
            const chatItem = document.createElement('div');
            chatItem.className = 'chat-item';
            chatItem.dataset.chatId = chat.id;
            
            const lastMessage = chat.last_message ? 
                (chat.last_message.length > 50 ? chat.last_message.substring(0, 50) + '...' : chat.last_message) : 
                'Нет сообщений';
            
            chatItem.innerHTML = `
                <div class="chat-name">${Utils.escapeHtml(chat.name)}</div>
                <div class="chat-last-message">${Utils.escapeHtml(lastMessage)}</div>
            `;

            chatItem.addEventListener('click', () => this.selectChat(chat));
            chatList.appendChild(chatItem);
        });
    }

    async selectChat(chat) {
        this.currentChat = chat;
        
        // Update UI
        document.querySelectorAll('.chat-item').forEach(item => item.classList.remove('active'));
        document.querySelector(`[data-chat-id="${chat.id}"]`).classList.add('active');
        
        document.getElementById('chat-header').innerHTML = `
            <div class="active-chat-header">
                <h3>${Utils.escapeHtml(chat.name)}</h3>
                <p>${chat.is_group ? 'Групповой чат' : chat.is_channel ? 'Канал' : 'Личный чат'}</p>
            </div>
        `;

        document.getElementById('message-input-container').style.display = 'block';
        
        // Join chat room
        this.socket.emit('join_chat', { chat_id: chat.id });
        
        // Load messages
        await this.loadMessages(chat.id);
    }

    async loadMessages(chatId) {
        try {
            const response = await fetch(`/api/messages/${chatId}`);
            if (!response.ok) throw new Error('Network error');
            
            const messages = await response.json();
            this.renderMessages(messages);
        } catch (error) {
            console.error('Error loading messages:', error);
            Utils.showNotification('Ошибка загрузки сообщений', 'error');
        }
    }

    renderMessages(messages) {
        const container = document.getElementById('messages-container');
        container.innerHTML = '';

        if (messages.length === 0) {
            container.innerHTML = `
                <div class="empty-state">
                    <i class="fas fa-comments"></i>
                    <p>Пока нет сообщений</p>
                    <p>Начните общение первым!</p>
                </div>
            `;
            return;
        }

        messages.forEach(message => {
            this.addMessageToChat(message);
        });

        this.scrollToBottom();
    }

    addMessageToChat(message) {
        const container = document.getElementById('messages-container');
        
        // Remove empty state if present
        const emptyState = container.querySelector('.empty-state');
        if (emptyState) {
            emptyState.remove();
        }

        const messageDiv = document.createElement('div');
        messageDiv.className = `message ${message.user_id === USER_ID ? 'own' : ''}`;
        
        messageDiv.innerHTML = `
            <div class="message-bubble">
                ${message.user_id !== USER_ID ? `<div class="message-sender">${Utils.escapeHtml(message.username)}</div>` : ''}
                <div class="message-content">${Utils.escapeHtml(message.content)}</div>
                <div class="message-time">${Utils.formatTime(message.timestamp)}</div>
            </div>
        `;

        container.appendChild(messageDiv);
        this.scrollToBottom();
    }

    async sendMessage() {
        const input = document.getElementById('message-text');
        const content = input.value.trim();

        if (!content || !this.currentChat) return;

        try {
            this.socket.emit('send_message', {
                chat_id: this.currentChat.id,
                message: content
            });

            input.value = '';
            this.adjustTextareaHeight();
        } catch (error) {
            console.error('Error sending message:', error);
            Utils.showNotification('Ошибка отправки сообщения', 'error');
        }
    }

    handleNewMessage(data) {
        if (this.currentChat && parseInt(data.chat_id) === parseInt(this.currentChat.id)) {
            this.addMessageToChat(data);
        }
    }

    startVideoCall() {
        if (!this.currentChat) {
            Utils.showNotification('Выберите чат для звонка', 'error');
            return;
        }
        
        this.socket.emit('start_call', {
            chat_id: this.currentChat.id,
            call_type: 'video'
        });
        
        window.open(`/video_call/${this.currentChat.id}`, '_blank');
        Utils.showNotification('Видеозвонок начат', 'success');
    }

    startVoiceCall() {
        if (!this.currentChat) {
            Utils.showNotification('Выберите чат для звонка', 'error');
            return;
        }
        
        this.socket.emit('start_call', {
            chat_id: this.currentChat.id,
            call_type: 'audio'
        });
        
        Utils.showNotification('Голосовой звонок начат', 'success');
    }

    handleIncomingCall(data) {
        const modal = document.getElementById('call-modal');
        const callerName = document.getElementById('caller-name');
        const callTitle = document.getElementById('call-title');
        
        callerName.textContent = `Вам звонит ${data.caller_name}`;
        callTitle.textContent = `${data.call_type === 'video' ? 'Видео' : 'Голосовой'} звонок`;
        
        this.currentCall = data;
        modal.style.display = 'block';
    }

    acceptCall() {
        if (!this.currentCall) return;
        
        this.socket.emit('join_call', { call_id: this.currentCall.call_id });
        
        if (this.currentCall.call_type === 'video') {
            window.open(`/video_call/${this.currentCall.chat_id}`, '_blank');
        }
        
        this.closeModals();
        Utils.showNotification('Вы присоединились к звонку', 'success');
    }

    declineCall() {
        if (!this.currentCall) return;
        
        this.socket.emit('leave_call', { call_id: this.currentCall.call_id });
        this.closeModals();
        Utils.showNotification('Звонок отклонен', 'info');
    }

    handleUserJoinedCall(data) {
        Utils.showNotification(`${data.username} присоединился к звонку`, 'info');
    }

    handleUserLeftCall(data) {
        Utils.showNotification(`${data.username} покинул звонок`, 'info');
    }

    // Utility methods
    handleKeyPress(e) {
        if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            this.sendMessage();
        }
    }

    triggerFileInput() {
        document.getElementById('file-input').click();
    }

    handleFileUpload(e) {
        const files = e.target.files;
        if (files.length > 0) {
            Utils.showNotification(`Выбран файл: ${files[0].name}`, 'info');
        }
        // Reset input
        e.target.value = '';
    }

    adjustTextareaHeight() {
        const textarea = document.getElementById('message-text');
        textarea.style.height = 'auto';
        textarea.style.height = Math.min(textarea.scrollHeight, 120) + 'px';
    }

    scrollToBottom() {
        const container = document.getElementById('messages-container');
        container.scrollTop = container.scrollHeight;
    }

    showCreateChatModal() {
        document.getElementById('create-chat-modal').style.display = 'block';
    }

    async createChat() {
        const nameInput = document.getElementById('chat-name');
        const name = nameInput.value.trim();

        if (!name) {
            Utils.showNotification('Введите название чата', 'error');
            return;
        }

        try {
            const response = await fetch('/api/create_chat', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify({
                    name: name,
                    type: 'private'
                })
            });

            const result = await response.json();

            if (result.success) {
                this.closeModals();
                this.loadChats();
                nameInput.value = '';
                Utils.showNotification('Чат успешно создан', 'success');
            } else {
                Utils.showNotification('Ошибка при создании чата', 'error');
            }
        } catch (error) {
            console.error('Error creating chat:', error);
            Utils.showNotification('Ошибка при создании чата', 'error');
        }
    }

    closeModals() {
        document.querySelectorAll('.modal').forEach(modal => {
            modal.style.display = 'none';
        });
    }

    handleOutsideClick(event) {
        if (event.target.classList.contains('modal')) {
            this.closeModals();
        }
    }
}

// Initialize the app when DOM is loaded
document.addEventListener('DOMContentLoaded', () => {
    window.chatApp = new SalamChat();
});