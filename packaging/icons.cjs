// Render the approved vector mark at each native resolution.
const sharp = require("../frontend/node_modules/sharp");
const fs = require("node:fs");
const path = require("node:path");
const root = path.resolve(__dirname, "..");
const source = fs.readFileSync(path.join(root, "assets/branding/gpt-studio-mark.svg"));
const render = size => sharp(source, {density: 2160}).resize(size).png().toBuffer();

async function build() {
  const sizes = [16, 20, 24, 32, 40, 48, 64, 128, 256];
  const frames = await Promise.all(sizes.map(render));
  const directory = Buffer.alloc(6 + 16 * frames.length);
  directory.writeUInt16LE(1, 2);
  directory.writeUInt16LE(frames.length, 4);
  let offset = directory.length;
  frames.forEach((frame, i) => {
    const p = 6 + 16 * i;
    directory[p] = directory[p + 1] = sizes[i] % 256;
    directory.writeUInt16LE(1, p + 4);
    directory.writeUInt16LE(32, p + 6);
    directory.writeUInt32LE(frame.length, p + 8);
    directory.writeUInt32LE(offset, p + 12);
    offset += frame.length;
  });
  fs.writeFileSync(path.join(root, "relay.ico"), Buffer.concat([directory, ...frames]));

  function block(name, bytes) {
    const header = Buffer.alloc(8);
    header.write(name, 0, 4, "ascii");
    header.writeUInt32BE(8 + bytes.length, 4);
    return Buffer.concat([header, bytes]);
  }
  const icons = [];
  for (const [name, size] of Object.entries({
    icp4: 16, icp5: 32, icp6: 64, ic07: 128, ic08: 256, ic09: 512, ic10: 1024,
  })) {
    icons.push(block(name, await render(size)));
  }
  fs.writeFileSync(path.join(root, "assets/branding/gpt-studio.icns"), block("icns", Buffer.concat(icons)));
}
build().catch(error => { console.error(error); process.exitCode = 1; });
