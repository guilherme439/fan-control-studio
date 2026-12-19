import { mount } from 'svelte'
import './app.css'
import App from './App.svelte'
import { installTooltips } from './lib/tooltips'

installTooltips()

const app = mount(App, {
  target: document.getElementById('app')!,
})

export default app
