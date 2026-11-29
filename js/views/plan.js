import { html } from '../lib/html.js';
import { seg } from '../ui/components.js';
import { renderPlanner } from './planner.js';
import { renderTodo } from './todo.js';

export const planView = {
  render(s, now) {
    const mode = s.settings.planMode;
    return html`<div class="view-seg">${seg('set', [['todo', 'To-do'], ['planner', 'Planner']], mode, { data: { path: 'settings.planMode' }, label: 'Plan section' })}</div><div data-key="plan-${mode}">${mode === 'planner' ? renderPlanner(s, now) : renderTodo(s)}</div>`;
  }
};
