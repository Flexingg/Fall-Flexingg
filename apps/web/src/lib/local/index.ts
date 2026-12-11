/**
 * Registers every in-app route (see router.ts) and exposes the dispatcher.
 */
import './me';
import './challenges';
import './friends';
import './notifications';
import './misc';
import './extras';

export { dispatch } from './router';
export { ctx, localStore } from './ctx';
