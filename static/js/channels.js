class ChannelsManager {
    constructor() {
        this.socket = io();
        this.currentChannel = null;
        this.channels = [];
        this.setupEventListeners();
        this.loadChannels();
    }

    setupEventListeners() {
        // UI события
        document.getElementById('create-channel-btn').addEventListener('click', this.showCreateChannelModal.bind(this));
        document.getElementById('confirm-create-channel').addEventListener('click', this.createChannel.bind(this));
        document.getElementById('subscribe-btn').addEventListener('click', this.subscribeToChannel.bind(this));
        document.getElementById('unsubscribe-btn').addEventListener('click', this.unsubscribeFromChannel.bind(this));
        document.getElementById('new-post-btn').addEventListener('click', this.showPostEditor.bind(this));
        document.getElementById('publish-post').addEventListener('click', this.publishPost.bind(this));
        document.getElementById('cancel-post').addEventListener('click', this.hidePostEditor.bind(this));

        // Socket события
        this.socket.on('new_channel_post', this.handleNewChannelPost.bind(this));
        
        // Закрытие модальных окон
        document.querySelectorAll('.close').forEach(close => {
            close.addEventListener('click', this.closeModals.bind(this));
        });

        // Закрытие по клику вне модального окна
        window.addEventListener('click', this.handleOutsideClick.bind(this));
    }

    async loadChannels() {
        try {
            const response = await fetch('/api/chats');
            if (!response.ok) throw new Error('Network error');
            
            const chats = await response.json();
            this.channels = chats.filter(chat => chat.is_channel);
            this.renderChannelsList(this.channels);
            this.renderMyChannelsList(this.channels);
            
        } catch (error) {
            console.error('Error loading channels:', error);
            Utils.showNotification('Ошибка загрузки каналов', 'error');
        }
    }

    renderChannelsList(channels) {
        const container = document.getElementById('channels-list');
        container.innerHTML = '';

        if (channels.length === 0) {
            container.innerHTML = `
                <div class="no-channels">
                    <i class="fas fa-broadcast-tower"></i>
                    <p>Пока нет каналов</p>
                    <p>Создайте первый канал!</p>
                </div>
            `;
            return;
        }

        channels.forEach(channel => {
            const channelElement = this.createChannelElement(channel);
            container.appendChild(channelElement);
        });
    }

    renderMyChannelsList(channels) {
        const container = document.getElementById('my-channels-list');
        container.innerHTML = '';

        const myChannels = channels; // В реальном приложении фильтровать по подписке
        
        if (myChannels.length === 0) {
            container.innerHTML = '<div class="no-subscriptions">Вы не подписаны на каналы</div>';
            return;
        }

        myChannels.forEach(channel => {
            const channelElement = document.createElement('div');
            channelElement.className = 'my-channel-item';
            channelElement.innerHTML = `
                <div class="channel-info">
                    <h5>${Utils.escapeHtml(channel.name)}</h5>
                    <span class="channel-role">Создатель</span>
                </div>
                <div class="channel-stats">
                    <span class="subscribers">0 подписчиков</span>
                </div>
            `;

            channelElement.addEventListener('click', () => {
                this.viewChannel(channel);
            });

            container.appendChild(channelElement);
        });
    }

    createChannelElement(channel) {
        const channelElement = document.createElement('div');
        channelElement.className = 'channel-item';
        channelElement.innerHTML = `
            <div class="channel-info">
                <h4>${Utils.escapeHtml(channel.name)}</h4>
                <p class="channel-description">Канал для общения</p>
                <div class="channel-stats">
                    <span class="subscribers"><i class="fas fa-users"></i> 0 подписчиков</span>
                    <span class="posts"><i class="fas fa-newspaper"></i> 0 публикаций</span>
                </div>
            </div>
            <button class="btn-view-channel" data-channel-id="${channel.id}">
                <i class="fas fa-eye"></i> Просмотреть
            </button>
        `;

        channelElement.querySelector('.btn-view-channel').addEventListener('click', (e) => {
            e.stopPropagation();
            this.viewChannel(channel);
        });

        return channelElement;
    }

    async viewChannel(channel) {
        this.currentChannel = channel;
        
        // Показываем контент канала
        document.getElementById('channel-welcome').style.display = 'none';
        document.getElementById('channel-posts').style.display = 'block';
        document.getElementById('channel-editor').style.display = 'none';
        
        // Обновляем заголовок
        document.getElementById('channel-title').textContent = channel.name;
        document.getElementById('current-channel-name').textContent = channel.name;
        
        // Проверяем подписку и права
        await this.checkSubscription(channel);
        
        // Загружаем публикации
        await this.loadChannelPosts(channel.id);
    }

    async checkSubscription(channel) {
        try {
            // В демо-версии считаем, что пользователь - создатель канала
            const isOwner = true;
            const isSubscribed = true;
            
            if (isSubscribed) {
                document.getElementById('subscribe-btn').style.display = 'none';
                document.getElementById('unsubscribe-btn').style.display = 'inline-block';
            } else {
                document.getElementById('subscribe-btn').style.display = 'inline-block';
                document.getElementById('unsubscribe-btn').style.display = 'none';
            }
            
            if (isOwner) {
                document.getElementById('new-post-btn').style.display = 'inline-block';
            } else {
                document.getElementById('new-post-btn').style.display = 'none';
            }
            
        } catch (error) {
            console.error('Error checking subscription:', error);
        }
    }

    async loadChannelPosts(channelId) {
        try {
            const response = await fetch(`/api/messages/${channelId}`);
            if (!response.ok) throw new Error('Network error');
            
            const posts = await response.json();
            this.renderChannelPosts(posts);
            
        } catch (error) {
            console.error('Error loading channel posts:', error);
            Utils.showNotification('Ошибка загрузки публикаций', 'error');
        }
    }

    renderChannelPosts(posts) {
        const container = document.getElementById('posts-container');
        container.innerHTML = '';

        if (posts.length === 0) {
            container.innerHTML = `
                <div class="no-posts">
                    <i class="fas fa-newspaper"></i>
                    <p>Пока нет публикаций</p>
                    <p>Будьте первым, кто опубликует сообщение!</p>
                </div>
            `;
            return;
        }

        posts.forEach(post => {
            const postElement = this.createPostElement(post);
            container.appendChild(postElement);
        });
    }

    createPostElement(post) {
        const postElement = document.createElement('div');
        postElement.className = 'channel-post';
        postElement.innerHTML = `
            <div class="post-header">
                <div class="post-author-info">
                    <span class="post-author">${Utils.escapeHtml(post.username)}</span>
                    <span class="post-role">Администратор</span>
                </div>
                <span class="post-time">${Utils.formatTime(post.timestamp)} • ${Utils.formatDate(post.timestamp)}</span>
            </div>
            <div class="post-content">
                ${Utils.escapeHtml(post.content)}
            </div>
            <div class="post-actions">
                <button class="post-action-btn">
                    <i class="far fa-thumbs-up"></i> 0
                </button>
                <button class="post-action-btn">
                    <i class="far fa-comment"></i> 0
                </button>
                <button class="post-action-btn">
                    <i class="fas fa-share"></i>
                </button>
            </div>
        `;

        return postElement;
    }

    async createChannel() {
        const nameInput = document.getElementById('channel-name');
        const descriptionInput = document.getElementById('channel-description');
        
        const name = nameInput.value.trim();
        const description = descriptionInput.value.trim();

        if (!name) {
            Utils.showNotification('Введите название канала', 'error');
            return;
        }

        try {
            const response = await fetch('/api/create_channel', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify({
                    name: name,
                    description: description
                })
            });

            const result = await response.json();

            if (result.success) {
                this.closeModals();
                nameInput.value = '';
                descriptionInput.value = '';
                await this.loadChannels();
                Utils.showNotification('Канал успешно создан!', 'success');
            } else {
                Utils.showNotification('Ошибка при создании канала: ' + result.error, 'error');
            }
        } catch (error) {
            console.error('Error creating channel:', error);
            Utils.showNotification('Ошибка при создании канала', 'error');
        }
    }

    async subscribeToChannel() {
        if (!this.currentChannel) return;

        try {
            const response = await fetch(`/api/channel/${this.currentChannel.id}/subscribe`, {
                method: 'POST'
            });

            const result = await response.json();

            if (result.success) {
                await this.checkSubscription(this.currentChannel);
                Utils.showNotification('Вы успешно подписались на канал!', 'success');
            } else {
                Utils.showNotification('Ошибка подписки: ' + result.error, 'error');
            }
        } catch (error) {
            console.error('Error subscribing to channel:', error);
            Utils.showNotification('Ошибка подписки на канал', 'error');
        }
    }

    async unsubscribeFromChannel() {
        if (!this.currentChannel) return;
        
        // В демо-версии просто показываем сообщение
        Utils.showNotification('Функция отписки будет доступна в следующем обновлении', 'info');
    }

    showPostEditor() {
        document.getElementById('channel-posts').style.display = 'none';
        document.getElementById('channel-editor').style.display = 'block';
        document.getElementById('post-content').focus();
    }

    hidePostEditor() {
        document.getElementById('channel-posts').style.display = 'block';
        document.getElementById('channel-editor').style.display = 'none';
        document.getElementById('post-content').value = '';
    }

    async publishPost() {
        const content = document.getElementById('post-content').value.trim();

        if (!content) {
            Utils.showNotification('Введите текст публикации', 'error');
            return;
        }

        try {
            // Используем обычное API сообщений для демо
            const response = await fetch('/api/create_chat', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify({
                    name: this.currentChannel.name,
                    type: 'channel'
                })
            });

            if (response.ok) {
                // Отправляем сообщение в канал
                this.socket.emit('send_message', {
                    chat_id: this.currentChannel.id,
                    message: content
                });

                this.hidePostEditor();
                await this.loadChannelPosts(this.currentChannel.id);
                Utils.showNotification('Публикация успешно создана!', 'success');
            } else {
                Utils.showNotification('Ошибка публикации', 'error');
            }
        } catch (error) {
            console.error('Error publishing post:', error);
            Utils.showNotification('Ошибка при создании публикации', 'error');
        }
    }

    handleNewChannelPost(data) {
        if (this.currentChannel && data.channel_id === this.currentChannel.id) {
            this.loadChannelPosts(this.currentChannel.id);
        }
    }

    showCreateChannelModal() {
        document.getElementById('create-channel-modal').style.display = 'block';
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

// Инициализация менеджера каналов
document.addEventListener('DOMContentLoaded', () => {
    window.channelsManager = new ChannelsManager();
});