// The Android widget's work, which Android asks for when it's added, resized, due an
// update (every 30 minutes), tapped or removed. A tick shows at once, then goes to the
// server, and the list is fetched again. See widget/TaskWidget.tsx for how it looks.
import { requestWidgetUpdate, type WidgetTaskHandlerProps } from 'react-native-android-widget';
import { forgetWidget, lastShown, load, tick, type Shown } from './server';
import { bothLooks } from './TaskWidget';

export const WIDGET = 'TaskList';

export async function look(widget: number) {
  const { shown, problem } = await load(widget);
  return bothLooks(shown, problem);
}

const without = (shown: Shown, task: string): Shown => ({ ...shown, tasks: shown.tasks.filter((t) => t.id !== task) });

export async function widgetTaskHandler({ widgetInfo, widgetAction, clickAction, clickActionData, renderWidget }: WidgetTaskHandlerProps) {
  const widget = widgetInfo.widgetId;
  if (widgetAction === 'WIDGET_DELETED') return forgetWidget(widget);
  if (widgetAction === 'WIDGET_CLICK' && clickAction === 'TICK') {
    const { list, task } = (clickActionData || {}) as { list?: string; task?: string };
    if (!list || !task) return;
    const before = await lastShown(widget);
    if (before) renderWidget(bothLooks(without(before, task), null));
    await tick(list, task).catch(() => {}); // if it didn't take, it shows again
  }
  if (['WIDGET_ADDED', 'WIDGET_UPDATE', 'WIDGET_RESIZED', 'WIDGET_CLICK'].includes(widgetAction)) renderWidget(await look(widget));
}

// From the app: when it's left, or its key changes, so the widgets show what's new
export function updateWidgets(): Promise<void> {
  return requestWidgetUpdate({ widgetName: WIDGET, renderWidget: (info) => look(info.widgetId) });
}
