const { spawn } = require('node:child_process');
const { createInterface } = require('node:readline');
const { randomUUID } = require('node:crypto');

class EngineBridge {
  constructor(command, args, options, onEvent) {
    this.pending = new Map();
    this.child = spawn(command, args, {
      ...options,
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe'],
      env: { ...process.env, PYTHONUTF8: '1', PYTHONUNBUFFERED: '1' },
    });
    this.closed = false;
    this.child.stderr.on('data', () => {}); // Never forward raw parser/provider data into renderer logs.
    createInterface({ input: this.child.stdout }).on('line', (line) => {
      let message;
      try {
        message = JSON.parse(line);
      } catch {
        return;
      }
      if (message.event) {
        onEvent(message);
        return;
      }
      const item = this.pending.get(message.id);
      if (!item) return;
      this.pending.delete(message.id);
      clearTimeout(item.timer);
      if (message.error) item.reject(new Error(message.error.message));
      else item.resolve(message.result);
    });
    const close = () => {
      if (this.closed) return;
      this.closed = true;
      for (const item of this.pending.values()) {
        clearTimeout(item.timer);
        item.reject(new Error('处理服务已退出。请重新打开应用，重新提交材料。'));
      }
      this.pending.clear();
      onEvent({ event: 'engine_closed', data: {} });
    };
    this.child.on('error', close);
    this.child.on('exit', close);
    this.child.stdin.on('error', close);
  }
  request(method, params = {}, id = randomUUID()) {
    if (this.closed)
      return Promise.reject(new Error('处理服务未运行。请检查 Python 环境或重新安装应用。'));
    if (this.pending.has(id)) return Promise.reject(new Error('重复任务 ID'));
    return new Promise((resolve, reject) => {
      const timer =
        method === 'review'
          ? undefined
          : setTimeout(() => {
              this.pending.delete(id);
              this.child.stdin.write(
                JSON.stringify({ id: randomUUID(), method: 'cancel', params: { request_id: id } }) +
                  '\n',
              );
              reject(new Error('任务超时，已请求停止。'));
            }, 270_000);
      this.pending.set(id, { resolve, reject, timer });
      this.child.stdin.write(JSON.stringify({ id, method, params }) + '\n');
    });
  }
  stop() {
    this.child.stdin.end();
    const timer = setTimeout(() => this.child.kill(), 2000);
    timer.unref();
  }
}
module.exports = { EngineBridge };
