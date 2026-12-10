import './lib/theme/tokens.css';
import './lib/theme/light.css';
import './lib/theme/dark.css';
import './lib/theme/content.css';
// Applies the theme to <html> before anything mounts.
import './lib/theme/theme.svelte';
import { mount } from 'svelte';
import App from './App.svelte';
import { locale } from './lib/i18n';

document.documentElement.lang = locale;

mount(App, { target: document.getElementById('app')! });
