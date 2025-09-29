// Импортируем WebSocket клиент
importScripts('websocket-client.js');

chrome.action.onClicked.addListener(() => {
    chrome.runtime.openOptionsPage();
});

// Инициализация WebSocket клиента при запуске расширения
chrome.runtime.onStartup.addListener(() => {
    console.log('Расширение запущено, инициализируем WebSocket клиент...');
    setTimeout(() => {
        wsClient.init();
    }, 2000); // Задержка для стабилизации
});

// Инициализация WebSocket клиента при установке/обновлении
chrome.runtime.onInstalled.addListener(() => {
    console.log('Расширение установлено/обновлено, инициализируем WebSocket клиент...');
    setTimeout(() => {
        wsClient.init();
    }, 2000);
});

// Переподключение при изменении настроек
chrome.storage.onChanged.addListener((changes, namespace) => {
    if (namespace === 'local' && (changes.authswitch || changes.authserver || changes.authusername || changes.authpassword || changes.pinginterval)) {
        console.log('Настройки авторизации изменены, переподключаемся...');
        wsClient.reconnect();
    }
});
