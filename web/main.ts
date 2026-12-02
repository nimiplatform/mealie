import { createApp } from 'vue';
import { createWebNimiAppSession, type NimiRemoteAppConfig } from '@nimiplatform/kit/auth/app/web';
import App from './Kitchen.vue';
declare const __NIMI_APP_WEB_CONFIG__: NimiRemoteAppConfig;
const session = createWebNimiAppSession(__NIMI_APP_WEB_CONFIG__);
const app = createApp(App, { session });
app.mount('#app');
void session.start();
if (import.meta.hot) import.meta.hot.dispose(() => { session.dispose(); app.unmount(); });
