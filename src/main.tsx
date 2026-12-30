import { render } from '@solidjs/web';
import './ui/theme/app.css';
import { Shell } from './ui/Shell';

const root = document.getElementById('root')!;
// Tells the script in index.html that nothing is missing.
root.dataset.started = 'yes';
root.textContent = '';
render(() => <Shell />, root);
