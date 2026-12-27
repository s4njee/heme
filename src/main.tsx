import { render } from '@solidjs/web';
import './ui/theme/app.css';
import { Shell } from './ui/Shell';

render(() => <Shell />, document.getElementById('root')!);
