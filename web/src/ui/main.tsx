/**
 * The entry point: boots the app layer and the 3D view (src/app/boot.ts), then renders the UI against them.
 * src/app/README.md is the API the components use.
 */
import { render } from 'preact';
import { bootApp } from '../app/boot';
import { App } from './App';
import './style.css';

const test = new URLSearchParams(location.search).get('test') === '1';
const runtime = bootApp({ test });

render(<App runtime={runtime} />, document.getElementById('app')!);
