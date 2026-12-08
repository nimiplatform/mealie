import { createApp } from 'vue';
import App from './Kitchen.vue';
import './kitchen.css';

const app = createApp(App);
app.mount('#app');
if (import.meta.hot) {
  import.meta.hot.dispose(() => {
    app.unmount();
  });
}
