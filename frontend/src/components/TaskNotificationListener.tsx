import { useEffect, useRef, useState } from 'react';
import api from '../api/client';
import toast from 'react-hot-toast';
import { PipelineItem } from '../types/pipeline';

export default function TaskNotificationListener() {
  const notifiedTasks = useRef<Set<string>>(new Set());
  const [deals, setDeals] = useState<PipelineItem[]>([]);

  useEffect(() => {
    const fetchDeals = async () => {
      try {
        const res = await api.get('/pipeline/');
        setDeals(res.data.items || []);
      } catch (err) {
        console.error('Failed to fetch deals for notifications', err);
      }
    };
    
    fetchDeals();
    const interval = setInterval(fetchDeals, 60000); // Check every minute
    return () => clearInterval(interval);
  }, []);

  useEffect(() => {
    if (!deals || deals.length === 0) return;

    const now = new Date().getTime();

    deals.forEach((deal) => {
      if (!deal.next_task_due || !deal.next_task_title) return;

      const dueTime = new Date(deal.next_task_due + (!deal.next_task_due.endsWith('Z') ? 'Z' : '')).getTime();
      const diffMins = (dueTime - now) / (1000 * 60);

      // Unique identifier for this task occurrence
      const taskKey = `${deal.id}-${dueTime}`;

      // Notify 20 mins before
      if (diffMins > 19 && diffMins <= 20 && !notifiedTasks.current.has(`${taskKey}-20`)) {
        notifiedTasks.current.add(`${taskKey}-20`);
        toast((t) => (
          <div className="flex flex-col gap-1 w-full min-w-[250px]">
            <div className="font-semibold text-amber-500">⏳ Task due in 20 mins!</div>
            <div className="text-sm text-muted-foreground mb-2">{deal.next_task_title}</div>
            <div className="flex gap-2">
              <button onClick={() => toast.dismiss(t.id)} className="flex-1 py-1 text-xs rounded-md border border-border hover:bg-muted transition-colors">Dismiss</button>
              <button onClick={() => { window.location.href = `/pipeline/${deal.id}`; toast.dismiss(t.id); }} className="flex-1 py-1 text-xs rounded-md bg-amber-500/20 text-amber-500 border border-amber-500/30 hover:bg-amber-500/30 transition-colors">View Deal</button>
            </div>
          </div>
        ), { duration: 8000 });
      }

      // Notify 10 mins before
      if (diffMins > 9 && diffMins <= 10 && !notifiedTasks.current.has(`${taskKey}-10`)) {
        notifiedTasks.current.add(`${taskKey}-10`);
        toast((t) => (
          <div className="flex flex-col gap-1 w-full min-w-[250px]">
            <div className="font-semibold text-orange-500">⏰ Task due in 10 mins!</div>
            <div className="text-sm text-muted-foreground mb-2">{deal.next_task_title}</div>
            <div className="flex gap-2">
              <button onClick={() => toast.dismiss(t.id)} className="flex-1 py-1 text-xs rounded-md border border-border hover:bg-muted transition-colors">Dismiss</button>
              <button onClick={() => { window.location.href = `/pipeline/${deal.id}`; toast.dismiss(t.id); }} className="flex-1 py-1 text-xs rounded-md bg-orange-500/20 text-orange-500 border border-orange-500/30 hover:bg-orange-500/30 transition-colors">View Deal</button>
            </div>
          </div>
        ), { duration: 10000 });
      }

      // Notify 5 mins before
      if (diffMins > 0 && diffMins <= 5 && !notifiedTasks.current.has(`${taskKey}-5`)) {
        notifiedTasks.current.add(`${taskKey}-5`);
        toast((t) => (
          <div className="flex flex-col gap-1 w-full min-w-[250px]">
            <div className="font-bold text-red-500">🚨 Task due soon!</div>
            <div className="text-sm text-muted-foreground mb-2">Due in {Math.ceil(diffMins)} mins: <br/><strong>{deal.next_task_title}</strong></div>
            <div className="flex gap-2">
              <button onClick={() => toast.dismiss(t.id)} className="flex-1 py-1 text-xs rounded-md border border-border hover:bg-muted transition-colors">Snooze</button>
              <button onClick={() => { window.location.href = `/pipeline/${deal.id}`; toast.dismiss(t.id); }} className="flex-1 py-1 text-xs rounded-md bg-red-500/20 text-red-500 border border-red-500/30 hover:bg-red-500/30 transition-colors shadow-sm">Join / View</button>
            </div>
          </div>
        ), { duration: 15000 });
      }
    });
  }, [deals]);

  return null;
}
