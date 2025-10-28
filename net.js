// net.js — capa de red (Ably Pub/Sub)
// Rellena ABLY_API_KEY antes de usar. Para más seguridad, considera Token Auth.
export const Net = (()=>{
  let ably = null;
  let channel = null;
  let roomId = null;

  function init(apiKey, clientId){
    ably = new Ably.Realtime({ key: apiKey, clientId }); // ⬅️ aquí
  }

  async function joinRoom(id){
    roomId = id;
    channel = ably.channels.get(`room:${roomId}`);
    await new Promise(resolve => channel.attach(resolve));
    return channel;
  }

  function on(event, cb){
    channel.subscribe(event, msg => cb(msg.data));
  }

  function emit(event, payload){
    channel.publish(event, payload);
  }

  async function enterPresence(data){
    await channel.presence.enter(data);
  }
  function onPresence(cbEnter, cbLeave){
    channel.presence.subscribe('enter', msg => cbEnter?.(msg));
    channel.presence.subscribe('leave', msg => cbLeave?.(msg));
  }

  function getRoomId(){ return roomId; }

  return { init, joinRoom, on, emit, enterPresence, onPresence, getRoomId };
})();
