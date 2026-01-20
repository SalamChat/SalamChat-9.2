class VideoCall {
    constructor() {
        this.localStream = null;
        this.remoteStreams = new Map();
        this.peerConnections = new Map();
        this.socket = io();
        this.currentCall = null;
        this.isVideoEnabled = true;
        this.isAudioEnabled = true;
        this.isScreenSharing = false;
        this.callStartTime = null;
        this.callTimer = null;
        
        this.setupEventListeners();
        this.initiateCall();
    }

    setupEventListeners() {
        // WebRTC события
        this.socket.on('webrtc_offer', this.handleOffer.bind(this));
        this.socket.on('webrtc_answer', this.handleAnswer.bind(this));
        this.socket.on('ice_candidate', this.handleICECandidate.bind(this));
        this.socket.on('user_joined_call', this.handleUserJoined.bind(this));
        this.socket.on('user_left_call', this.handleUserLeft.bind(this));

        // UI события
        document.getElementById('toggle-video').addEventListener('click', this.toggleVideo.bind(this));
        document.getElementById('toggle-audio').addEventListener('click', this.toggleAudio.bind(this));
        document.getElementById('toggle-screen').addEventListener('click', this.toggleScreenShare.bind(this));
        document.getElementById('end-call').addEventListener('click', this.endCall.bind(this));
        document.getElementById('copy-invite').addEventListener('click', this.copyInviteLink.bind(this));
        document.getElementById('share-invite').addEventListener('click', this.shareInviteLink.bind(this));
        document.getElementById('invite-participants').addEventListener('click', this.showInviteModal.bind(this));

        // Модальные окна
        document.querySelectorAll('.close').forEach(close => {
            close.addEventListener('click', this.closeModals.bind(this));
        });

        // Закрытие по клику вне модального окна
        window.addEventListener('click', this.handleOutsideClick.bind(this));

        // Обработчик закрытия страницы
        window.addEventListener('beforeunload', this.endCall.bind(this));
    }

    async initiateCall() {
        try {
            // Получаем медиапоток
            this.localStream = await navigator.mediaDevices.getUserMedia({
                video: {
                    width: { ideal: 1280 },
                    height: { ideal: 720 }
                },
                audio: {
                    echoCancellation: true,
                    noiseSuppression: true,
                    autoGainControl: true
                }
            });
            
            // Отображаем локальное видео
            const localVideo = document.getElementById('localVideo');
            localVideo.srcObject = this.localStream;
            
            // Присоединяемся к комнате звонка
            this.socket.emit('join_call', { call_id: CHAT_ID });
            
            // Запускаем таймер звонка
            this.startCallTimer();
            
            Utils.showNotification('Видеозвонок начат', 'success');
            
        } catch (error) {
            console.error('Error accessing media devices:', error);
            Utils.showNotification('Не удалось получить доступ к камере и микрофону', 'error');
            
            // Показываем fallback интерфейс
            this.showFallbackInterface();
        }
    }

    showFallbackInterface() {
        document.getElementById('call-status').textContent = 'Аудиозвонок (камера недоступна)';
        document.getElementById('local-status').textContent = 'Камера отключена';
    }

    async createPeerConnection(userId) {
        const configuration = {
            iceServers: [
                { urls: 'stun:stun.l.google.com:19302' },
                { urls: 'stun:stun1.l.google.com:19302' },
                { urls: 'stun:stun2.l.google.com:19302' }
            ]
        };

        const peerConnection = new RTCPeerConnection(configuration);
        this.peerConnections.set(userId, peerConnection);

        // Добавляем локальный поток
        this.localStream.getTracks().forEach(track => {
            peerConnection.addTrack(track, this.localStream);
        });

        // Обработчики событий WebRTC
        peerConnection.onicecandidate = (event) => {
            if (event.candidate) {
                this.socket.emit('ice_candidate', {
                    chat_id: CHAT_ID,
                    target_user_id: userId,
                    candidate: event.candidate
                });
            }
        };

        peerConnection.ontrack = (event) => {
            const remoteStream = event.streams[0];
            this.remoteStreams.set(userId, remoteStream);
            this.addRemoteVideo(userId, remoteStream);
            this.updateParticipantsList();
        };

        peerConnection.onconnectionstatechange = () => {
            console.log(`Connection state for user ${userId}:`, peerConnection.connectionState);
            this.updateConnectionStatus(userId, peerConnection.connectionState);
        };

        // Создаем оффер
        try {
            const offer = await peerConnection.createOffer({
                offerToReceiveAudio: true,
                offerToReceiveVideo: true
            });
            await peerConnection.setLocalDescription(offer);
            
            this.socket.emit('webrtc_offer', {
                chat_id: CHAT_ID,
                target_user_id: userId,
                offer: offer
            });
        } catch (error) {
            console.error('Error creating offer:', error);
        }
    }

    async handleOffer(data) {
        const userId = data.target_user_id;
        
        if (!this.peerConnections.has(userId)) {
            await this.createPeerConnection(userId);
        }
        
        const peerConnection = this.peerConnections.get(userId);
        await peerConnection.setRemoteDescription(data.offer);
        
        const answer = await peerConnection.createAnswer();
        await peerConnection.setLocalDescription(answer);
        
        this.socket.emit('webrtc_answer', {
            chat_id: CHAT_ID,
            target_user_id: userId,
            answer: answer
        });
    }

    async handleAnswer(data) {
        const userId = data.target_user_id;
        const peerConnection = this.peerConnections.get(userId);
        
        if (peerConnection) {
            await peerConnection.setRemoteDescription(data.answer);
        }
    }

    async handleICECandidate(data) {
        const userId = data.target_user_id;
        const peerConnection = this.peerConnections.get(userId);
        
        if (peerConnection) {
            await peerConnection.addIceCandidate(data.candidate);
        }
    }

    handleUserJoined(data) {
        this.createPeerConnection(data.user_id);
        this.addParticipantToList(data.username);
        this.updateParticipantsList();
        Utils.showNotification(`${data.username} присоединился к звонку`, 'info');
    }

    handleUserLeft(data) {
        const userId = data.user_id;
        
        // Закрываем соединение
        const peerConnection = this.peerConnections.get(userId);
        if (peerConnection) {
            peerConnection.close();
            this.peerConnections.delete(userId);
        }
        
        // Удаляем видео
        this.removeRemoteVideo(userId);
        
        // Удаляем из списка участников
        this.removeParticipantFromList(data.username);
        this.updateParticipantsList();
        
        Utils.showNotification(`${data.username} покинул звонок`, 'info');
    }

    addRemoteVideo(userId, stream) {
        const videoContainer = document.getElementById('video-container');
        
        const videoItem = document.createElement('div');
        videoItem.className = 'video-item remote-video';
        videoItem.id = `remote-video-${userId}`;
        
        videoItem.innerHTML = `
            <video autoplay playsinline></video>
            <div class="video-label">
                <i class="fas fa-user"></i> ${this.getUsername(userId)}
                <span class="video-status" id="remote-status-${userId}">подключен</span>
            </div>
        `;
        
        const video = videoItem.querySelector('video');
        video.srcObject = stream;
        
        videoContainer.appendChild(videoItem);
        this.updateVideoLayout();
    }

    removeRemoteVideo(userId) {
        const videoElement = document.getElementById(`remote-video-${userId}`);
        if (videoElement) {
            videoElement.remove();
        }
        this.updateVideoLayout();
    }

    updateVideoLayout() {
        const videoContainer = document.getElementById('video-container');
        const videoCount = videoContainer.children.length;
        
        // Адаптивная сетка в зависимости от количества видео
        if (videoCount <= 2) {
            videoContainer.style.gridTemplateColumns = 'repeat(1, 1fr)';
        } else if (videoCount <= 4) {
            videoContainer.style.gridTemplateColumns = 'repeat(2, 1fr)';
        } else {
            videoContainer.style.gridTemplateColumns = 'repeat(3, 1fr)';
        }
    }

    addParticipantToList(username) {
        const participantsList = document.getElementById('participants-list');
        const listItem = document.createElement('div');
        listItem.className = 'participant-item';
        listItem.innerHTML = `
            <i class="fas fa-user"></i>
            <span>${username}</span>
            <span class="participant-status online"></span>
        `;
        participantsList.appendChild(listItem);
        
        this.updateParticipantCount();
    }

    removeParticipantFromList(username) {
        const participantsList = document.getElementById('participants-list');
        const items = participantsList.getElementsByClassName('participant-item');
        
        for (let item of items) {
            if (item.textContent.includes(username)) {
                item.remove();
                break;
            }
        }
        
        this.updateParticipantCount();
    }

    updateParticipantsList() {
        // Обновляем общее состояние участников
        const participantCount = this.peerConnections.size + 1; // +1 для локального пользователя
        this.updateParticipantCount();
        
        if (participantCount > 1) {
            document.getElementById('call-status').textContent = 'Групповой видеозвонок';
        } else {
            document.getElementById('call-status').textContent = 'Ожидание участников...';
        }
    }

    updateParticipantCount() {
        const count = document.getElementById('participants-list').children.length;
        document.getElementById('participant-count').textContent = `Участников: ${count}`;
        document.getElementById('participants-count').textContent = count;
    }

    updateConnectionStatus(userId, status) {
        const statusElement = document.getElementById(`remote-status-${userId}`);
        if (statusElement) {
            statusElement.textContent = status;
            statusElement.className = `video-status ${status}`;
        }
    }

    async toggleVideo() {
        this.isVideoEnabled = !this.isVideoEnabled;
        const videoTracks = this.localStream.getVideoTracks();
        
        videoTracks.forEach(track => {
            track.enabled = this.isVideoEnabled;
        });
        
        const btn = document.getElementById('toggle-video');
        btn.classList.toggle('video-active', this.isVideoEnabled);
        btn.classList.toggle('video-inactive', !this.isVideoEnabled);
        btn.title = this.isVideoEnabled ? 'Выключить видео' : 'Включить видео';
        
        document.getElementById('local-status').textContent = this.isVideoEnabled ? '' : 'Видео выключено';
        
        Utils.showNotification(this.isVideoEnabled ? 'Видео включено' : 'Видео выключено', 'info');
    }

    async toggleAudio() {
        this.isAudioEnabled = !this.isAudioEnabled;
        const audioTracks = this.localStream.getAudioTracks();
        
        audioTracks.forEach(track => {
            track.enabled = this.isAudioEnabled;
        });
        
        const btn = document.getElementById('toggle-audio');
        btn.classList.toggle('audio-active', this.isAudioEnabled);
        btn.classList.toggle('audio-inactive', !this.isAudioEnabled);
        btn.title = this.isAudioEnabled ? 'Выключить микрофон' : 'Включить микрофон';
        
        Utils.showNotification(this.isAudioEnabled ? 'Микрофон включен' : 'Микрофон выключен', 'info');
    }

    async toggleScreenShare() {
        try {
            if (!this.isScreenSharing) {
                // Начинаем демонстрацию экрана
                const screenStream = await navigator.mediaDevices.getDisplayMedia({
                    video: {
                        cursor: 'always',
                        displaySurface: 'window'
                    },
                    audio: false
                });
                
                // Заменяем видеотрек в существующих соединениях
                const videoTrack = screenStream.getVideoTracks()[0];
                
                this.peerConnections.forEach((peerConnection, userId) => {
                    const sender = peerConnection.getSenders().find(s => 
                        s.track && s.track.kind === 'video'
                    );
                    if (sender) {
                        sender.replaceTrack(videoTrack);
                    }
                });
                
                // Обновляем локальное видео
                const localVideo = document.getElementById('localVideo');
                const mixedStream = new MediaStream([
                    videoTrack,
                    ...this.localStream.getAudioTracks()
                ]);
                localVideo.srcObject = mixedStream;
                
                this.isScreenSharing = true;
                
                // Обработчик окончания демонстрации экрана
                videoTrack.onended = () => {
                    this.toggleScreenShare();
                };
                
            } else {
                // Возвращаем обычную камеру
                const cameraStream = await navigator.mediaDevices.getUserMedia({
                    video: true,
                    audio: true
                });
                
                const videoTrack = cameraStream.getVideoTracks()[0];
                
                this.peerConnections.forEach((peerConnection, userId) => {
                    const sender = peerConnection.getSenders().find(s => 
                        s.track && s.track.kind === 'video'
                    );
                    if (sender) {
                        sender.replaceTrack(videoTrack);
                    }
                });
                
                const localVideo = document.getElementById('localVideo');
                localVideo.srcObject = cameraStream;
                
                this.isScreenSharing = false;
            }
            
            const btn = document.getElementById('toggle-screen');
            btn.classList.toggle('screen-sharing', this.isScreenSharing);
            btn.title = this.isScreenSharing ? 'Остановить демонстрацию' : 'Демонстрация экрана';
            
            Utils.showNotification(
                this.isScreenSharing ? 'Демонстрация экрана начата' : 'Демонстрация экрана остановлена',
                'info'
            );
            
        } catch (error) {
            console.error('Error toggling screen share:', error);
            if (error.name !== 'NotAllowedError') {
                Utils.showNotification('Ошибка демонстрации экрана', 'error');
            }
        }
    }

    startCallTimer() {
        this.callStartTime = new Date();
        this.callTimer = setInterval(() => {
            const now = new Date();
            const duration = Math.floor((now - this.callStartTime) / 1000);
            const minutes = Math.floor(duration / 60).toString().padStart(2, '0');
            const seconds = (duration % 60).toString().padStart(2, '0');
            document.getElementById('call-duration').textContent = `${minutes}:${seconds}`;
        }, 1000);
    }

    stopCallTimer() {
        if (this.callTimer) {
            clearInterval(this.callTimer);
            this.callTimer = null;
        }
    }

    endCall() {
        // Останавливаем таймер
        this.stopCallTimer();
        
        // Закрываем все соединения
        this.peerConnections.forEach((peerConnection, userId) => {
            peerConnection.close();
        });
        
        // Останавливаем локальный поток
        if (this.localStream) {
            this.localStream.getTracks().forEach(track => track.stop());
        }
        
        // Уведомляем сервер о выходе из звонка
        this.socket.emit('leave_call', { call_id: CHAT_ID });
        
        Utils.showNotification('Звонок завершен', 'info');
        
        // Закрываем окно или возвращаем в чат
        setTimeout(() => {
            if (window.opener) {
                window.close();
            } else {
                window.history.back();
            }
        }, 1000);
    }

    showInviteModal() {
        const modal = document.getElementById('invite-modal');
        const inviteLink = document.getElementById('invite-link');
        
        inviteLink.value = `${window.location.origin}/video_call/${CHAT_ID}`;
        modal.style.display = 'block';
    }

    copyInviteLink() {
        const inviteLink = document.getElementById('invite-link');
        inviteLink.select();
        document.execCommand('copy');
        Utils.showNotification('Ссылка скопирована в буфер обмена', 'success');
    }

    shareInviteLink() {
        const inviteLink = document.getElementById('invite-link').value;
        
        if (navigator.share) {
            navigator.share({
                title: 'Присоединяйтесь к видеозвонку',
                text: 'Присоединяйтесь к моему видеозвонку в SalamChat',
                url: inviteLink
            });
        } else {
            this.copyInviteLink();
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

    getUsername(userId) {
        // В реальном приложении нужно получать имя пользователя по ID
        return `Участник ${userId}`;
    }
}

// Инициализация видеозвонка
document.addEventListener('DOMContentLoaded', () => {
    window.videoCall = new VideoCall();
});