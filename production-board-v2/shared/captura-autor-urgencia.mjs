export function autorUrgenciaVersion({urgent,previousUrgent=false,previousMarkedBy=null,actorId}) {
 if (!urgent) return null;
 return previousUrgent ? previousMarkedBy : actorId;
}
