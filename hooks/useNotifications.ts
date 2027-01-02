import { useState, useEffect, useCallback, useRef } from 'react';
import { supabase } from '../supabase';
import { filterNotificationsForRecipient } from '../utils/notifications';

export interface AppNotification {
  id: string;
  recipient_id: string;
  title: string;
  body?: string;
  type: string;
  is_read: boolean;
  link?: string;
  metadata?: Record<string, any>;
  created_at: string;
}

export const useNotifications = (recipientId: string | undefined) => {
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const recipientRef=useRef(recipientId);recipientRef.current=recipientId;
  const requestRef=useRef(0);
  const [loading, setLoading] = useState(true);
  const [error,setError]=useState('');

  const fetchNotifications = useCallback(async () => {
    if (!recipientId) return;
    const request=++requestRef.current;
    try {
      const [rows,countResult]=await Promise.all([
        supabase.from('notifications').select('*').eq('recipient_id',recipientId).order('created_at',{ascending:false}).limit(50),
        supabase.from('notifications').select('id',{count:'exact',head:true}).eq('recipient_id',recipientId).eq('is_read',false)
      ]);
      if(recipientRef.current!==recipientId || request!==requestRef.current)return;
      if(rows.error || countResult.error)throw new Error('Notification request failed');
      setError('');
      setNotifications(filterNotificationsForRecipient(rows.data || [], recipientId));setUnreadCount(countResult.count || 0);
    } catch {
      if(recipientRef.current===recipientId)setError('Notifications could not load. Retry to see current unread counts.');
    }
  }, [recipientId]);

  const markAsRead = useCallback(async (id: string) => {
    if (!recipientId) return;
    // Optimistic update
    setNotifications(prev => prev.map(n => n.id === id ? { ...n, is_read: true } : n));
    setUnreadCount(prev => Math.max(0, prev - 1));
    try {
      const {error} = await supabase.from('notifications').update({ is_read: true }).eq('id', id).eq('recipient_id', recipientId);
      if(error) throw error;
    } catch {
      setError('Read status was not saved. Retry.');
      // Revert optimistic update on failure
      setNotifications(prev => prev.map(n => n.id === id ? { ...n, is_read: false } : n));
      setUnreadCount(prev => prev + 1);
    }
  }, [recipientId]);

  const markAllAsRead = useCallback(async () => {
    if (!recipientId) return;
    setNotifications(prev => prev.map(n => ({ ...n, is_read: true })));
    setUnreadCount(0);
    try {
      const {error} = await supabase.from('notifications').update({ is_read: true }).eq('recipient_id', recipientId).eq('is_read', false);
      if(error) throw error;
    } catch {
      setError('Mark all as read failed. Retry.');
      fetchNotifications();
    }
  }, [recipientId, fetchNotifications]);

  // Initial fetch
  useEffect(() => {
    if (!recipientId) return;
    setLoading(true);
    fetchNotifications().finally(() => setLoading(false));
  }, [recipientId, fetchNotifications]);

  // Realtime delivery plus immediate refresh after local writes and on return to the tab.
  useEffect(() => {
    if (!recipientId) {setNotifications([]);setUnreadCount(0);return;}
    const refresh=()=>{if(document.visibilityState!=='hidden')void fetchNotifications();};
    const channel=supabase.channel(`notifications:${recipientId}`).on('postgres_changes',{event:'*',schema:'public',table:'notifications',filter:`recipient_id=eq.${recipientId}`},refresh).subscribe();
    const interval=setInterval(refresh,10000);
    window.addEventListener('dococlock-data-changed',refresh);
    window.addEventListener('focus',refresh);
    document.addEventListener('visibilitychange',refresh);
    return ()=>{clearInterval(interval);void supabase.removeChannel(channel);window.removeEventListener('dococlock-data-changed',refresh);window.removeEventListener('focus',refresh);document.removeEventListener('visibilitychange',refresh);};
  },[recipientId,fetchNotifications]);

  return { notifications, unreadCount, loading, error, markAsRead, markAllAsRead, refresh: fetchNotifications };
};
