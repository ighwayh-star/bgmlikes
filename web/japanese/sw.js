self.addEventListener('push',event=>{
  let data;try{data=event.data.json();}catch{return;}
  if(data.expires_at && Date.now() > data.expires_at * 1000) return;
  event.waitUntil(self.registration.showNotification(data.title||'日语学习提醒',{
    body:data.body||'今日学习内容已准备好。',tag:data.tag||'japanese-daily',
    icon:'/japanese/assets/icon.svg',data:{url:'/japanese/'}}));
});
self.addEventListener('notificationclick',event=>{
  event.notification.close();
  event.waitUntil(clients.matchAll({type:'window',includeUncontrolled:true}).then(async windows=>{
    const existing=windows.find(w=>new URL(w.url).origin===self.location.origin&&new URL(w.url).pathname.startsWith('/japanese/'));
    if(existing){await existing.navigate('/japanese/');return existing.focus();}
    return clients.openWindow('/japanese/');
  }));
});
