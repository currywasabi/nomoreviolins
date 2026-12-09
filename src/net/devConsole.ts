import { Room } from './room';

/**
 * 개발 전용: 브라우저 콘솔에서 방 연결을 손으로 확인하는 도구 (dev 서버에서만 불러옴).
 *   탭 A:  await nmv.create('가')            → 방 코드 출력
 *   탭 B:  await nmv.join('1234', '나')
 *   nmv.say('안녕')        reliable 로 전원에게
 *   nmv.ping()             fast 채널로 전원에게
 *   nmv.who()              지금 멤버
 *   nmv.leave()
 */
let room: Room | null = null;

function watch(r: Room): void {
  r.on('join', (m) => console.log(`[nmv] 입장: ${m.name} (${m.id})`));
  r.on('leave', (m) => console.log(`[nmv] 퇴장: ${m.name} (${m.id})`));
  r.on('message', (from, msg, ch) => console.log(`[nmv] ${from.name} (${ch}):`, msg));
}

const nmv = {
  async create(name = '방장') {
    room?.leave();
    room = await Room.create(name);
    watch(room);
    console.log(`[nmv] 방 코드: ${room.code}`);
    return room.code;
  },
  async join(code: string, name = '손님') {
    room?.leave();
    room = await Room.join(code, name);
    watch(room);
    console.log(`[nmv] 입장 완료, 방장 ${room.hostId}`);
  },
  say(text: string) {
    room?.send({ chat: text });
  },
  ping() {
    room?.send({ ping: performance.now() }, { channel: 'fast' });
  },
  who() {
    return room ? [room.self, ...room.remoteMembers] : [];
  },
  leave() {
    room?.leave();
    room = null;
  },
};

(window as unknown as { nmv: typeof nmv }).nmv = nmv;
