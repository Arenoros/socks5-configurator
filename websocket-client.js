/**
 * WebSocket клиент для Chrome расширения
 * Обеспечивает авторизацию и добавление IP через WebSocket с автоматическим переподключением
 */

class WebSocketClient {
    constructor() {
        this.socket = null;
        this.isConnected = false;
        this.reconnectAttempts = 0;
        this.maxReconnectAttempts = 10;
        this.reconnectInterval = 5000; // 5 секунд
        this.pingInterval = null;
        this.pingTimeout = null;
        this.settings = {};
        this.currentIP = null;
    }

    /**
     * Инициализация WebSocket клиента
     */
    async init() {
        try {
            // Загружаем настройки
            await this.loadSettings();
            
            if (this.settings.authswitch !== 'on') {
                console.log('WebSocket авторизация отключена');
                return;
            }

            // Получаем текущий IP
            this.currentIP = await this.getCurrentIP();
            if (!this.currentIP) {
                console.error('Не удалось получить IP адрес');
                return;
            }

            console.log('Текущий IP:', this.currentIP);
            
            // Подключаемся к WebSocket серверу
            await this.connect();
            
        } catch (error) {
            console.error('Ошибка инициализации WebSocket клиента:', error);
        }
    }

    /**
     * Загрузка настроек из Chrome storage
     */
    async loadSettings() {
        return new Promise((resolve) => {
            chrome.storage.local.get([
                'authswitch', 'authserver', 'authusername', 'authpassword', 'pinginterval'
            ], (settings) => {
                this.settings = {
                    authswitch: settings.authswitch || 'on',
                    authserver: settings.authserver || 'http://localhost:5000',
                    authusername: settings.authusername || 'admin',
                    authpassword: settings.authpassword || 'admin123',
                    pinginterval: parseInt(settings.pinginterval) || 30 // секунды
                };
                resolve();
            });
        });
    }

    /**
     * Получение текущего IP адреса
     */
    async getCurrentIP() {
        try {
            const response = await fetch('https://ipinfo.io/ip');
            return await response.text();
        } catch (error) {
            console.error('Ошибка получения IP:', error);
            return null;
        }
    }

    /**
     * Подключение к WebSocket серверу
     */
    async connect() {
        try {
            // Преобразуем HTTP URL в WebSocket URL
            const wsUrl = this.settings.authserver
                .replace('http://', 'ws://')
                .replace('https://', 'wss://') + '/socket.io/?EIO=4&transport=websocket';
            
            console.log('Подключение к WebSocket:', wsUrl);
            
            this.socket = new WebSocket(wsUrl);
            
            this.socket.onopen = () => {
                console.log('WebSocket подключен');
                this.isConnected = true;
                this.reconnectAttempts = 0;
                this.startPing();
                this.authenticate();
            };

            this.socket.onmessage = (event) => {
                this.handleMessage(event);
            };

            this.socket.onclose = (event) => {
                console.log('WebSocket отключен:', event.code, event.reason);
                this.isConnected = false;
                this.stopPing();
                this.scheduleReconnect();
            };

            this.socket.onerror = (error) => {
                console.error('Ошибка WebSocket:', error);
            };

        } catch (error) {
            console.error('Ошибка подключения к WebSocket:', error);
            this.scheduleReconnect();
        }
    }

    /**
     * Обработка входящих сообщений
     */
    handleMessage(event) {
        try {
            const data = JSON.parse(event.data);
            
            switch (data[0]) {
                case 'connected':
                    console.log('Сервер подтвердил подключение');
                    break;
                    
                case 'auth_success':
                    console.log('Авторизация успешна:', data[1].message);
                    this.addCurrentIP();
                    break;
                    
                case 'auth_error':
                    console.error('Ошибка авторизации:', data[1].message);
                    break;
                    
                case 'ip_added':
                    console.log('IP добавлен:', data[1].message);
                    break;
                    
                case 'error':
                    console.error('Ошибка сервера:', data[1].message);
                    break;
                    
                case 'ping':
                    this.handlePing(data[1]);
                    break;
                    
                case 'pong':
                    this.handlePong(data[1]);
                    break;
                    
                case 'ip_list_updated':
                    console.log('Список IP обновлен:', data[1].ips);
                    break;
                    
                default:
                    console.log('Неизвестное сообщение:', data);
            }
        } catch (error) {
            console.error('Ошибка обработки сообщения:', error);
        }
    }

    /**
     * Авторизация через WebSocket
     */
    authenticate() {
        if (!this.isConnected) return;
        
        const authData = {
            username: this.settings.authusername,
            password: this.settings.authpassword
        };
        
        this.send('authenticate', authData);
    }

    /**
     * Добавление текущего IP
     */
    addCurrentIP() {
        if (!this.isConnected || !this.currentIP) return;
        
        this.send('add_ip', { ip: this.currentIP.trim() });
    }

    /**
     * Отправка сообщения на сервер
     */
    send(event, data) {
        if (!this.isConnected || !this.socket) return;
        
        try {
            const message = JSON.stringify([event, data]);
            this.socket.send(message);
        } catch (error) {
            console.error('Ошибка отправки сообщения:', error);
        }
    }

    /**
     * Обработка ping от сервера
     */
    handlePing(data) {
        console.log('Получен ping от сервера');
        this.send('ping', { timestamp: Date.now() });
    }

    /**
     * Обработка pong от сервера
     */
    handlePong(data) {
        console.log('Получен pong от сервера');
    }

    /**
     * Запуск ping механизма
     */
    startPing() {
        this.stopPing(); // Останавливаем предыдущий ping если есть
        
        this.pingInterval = setInterval(() => {
            if (this.isConnected) {
                this.send('ping', { timestamp: Date.now() });
                
                // Устанавливаем таймаут для pong
                this.pingTimeout = setTimeout(() => {
                    console.log('Pong не получен, переподключаемся...');
                    this.socket.close();
                }, 10000); // 10 секунд таймаут
            }
        }, this.settings.pinginterval * 1000);
    }

    /**
     * Остановка ping механизма
     */
    stopPing() {
        if (this.pingInterval) {
            clearInterval(this.pingInterval);
            this.pingInterval = null;
        }
        if (this.pingTimeout) {
            clearTimeout(this.pingTimeout);
            this.pingTimeout = null;
        }
    }

    /**
     * Планирование переподключения
     */
    scheduleReconnect() {
        if (this.reconnectAttempts >= this.maxReconnectAttempts) {
            console.log('Достигнуто максимальное количество попыток переподключения');
            return;
        }

        this.reconnectAttempts++;
        const delay = this.reconnectInterval * this.reconnectAttempts;
        
        console.log(`Переподключение через ${delay/1000} секунд (попытка ${this.reconnectAttempts}/${this.maxReconnectAttempts})`);
        
        setTimeout(() => {
            this.connect();
        }, delay);
    }

    /**
     * Отключение от WebSocket
     */
    disconnect() {
        this.stopPing();
        if (this.socket) {
            this.socket.close();
            this.socket = null;
        }
        this.isConnected = false;
    }

    /**
     * Переподключение принудительно
     */
    reconnect() {
        this.disconnect();
        this.reconnectAttempts = 0;
        setTimeout(() => {
            this.connect();
        }, 1000);
    }
}

// Создаем глобальный экземпляр WebSocket клиента
const wsClient = new WebSocketClient();

// Экспортируем для использования в других файлах
if (typeof module !== 'undefined' && module.exports) {
    module.exports = WebSocketClient;
}
