import { useEffect } from 'react';
import { notificationDismissed } from '../features/ui/uiSlice';
import type { AppNotification } from '../features/ui/uiSlice';
import { useAppDispatch, useAppSelector } from '../store/hooks';

function NotificationItem({ notification }: { notification: AppNotification }) {
  const dispatch = useAppDispatch();

  useEffect(() => {
    const timer = window.setTimeout(
      () => dispatch(notificationDismissed(notification.id)),
      6000,
    );
    return () => window.clearTimeout(timer);
  }, [dispatch, notification.id]);

  return (
    <div
      className={`app-notification app-notification--${notification.kind}`}
      role={notification.kind === 'error' ? 'alert' : 'status'}
    >
      <span>{notification.message}</span>
      <button
        type="button"
        aria-label="Dismiss notification"
        onClick={() => dispatch(notificationDismissed(notification.id))}
      >
        ×
      </button>
    </div>
  );
}

export function NotificationRegion() {
  const notifications = useAppSelector((state) => state.ui.notifications);
  return (
    <div className="notification-region" aria-live="polite" aria-relevant="additions">
      {notifications.map((notification) => (
        <NotificationItem key={notification.id} notification={notification} />
      ))}
    </div>
  );
}
