self.addEventListener('push', event => {
 const {title,body,post}=event.data.json()
 event.waitUntil(self.registration.showNotification(title,{body,tag:post,icon:'/icon.png',data:post}))
})
self.addEventListener('notificationclick',event=>{
 event.notification.close()
 event.waitUntil(self.clients.openWindow('/#post/'+encodeURIComponent(event.notification.data)))
})
