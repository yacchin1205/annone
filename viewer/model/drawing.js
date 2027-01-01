import { AmbientLight, AxesHelper, Box3, DirectionalLight, EdgesGeometry, LineBasicMaterial, LineSegments, Mesh, MeshLambertMaterial, OrthographicCamera, PerspectiveCamera, Scene, Vector3, WebGLRenderer } from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js';

// Not y, which is up to three.js: a model for a 3D printer stands on the
// plane of x and y.
const UP = new Vector3(0, 0, 1);
const AXES = ['X', 'Y', 'Z'];

// Third-angle projection, not first-angle: the top is above the front, the
// right side to the right of it.
const SIDES = [
  { name: 'Top', from: [0, 0, 1], up: [0, 1, 0], across: 'X', along: 'Y', cell: [0, 0] },
  { name: 'Front', from: [0, -1, 0], up: [0, 0, 1], across: 'X', along: 'Z', cell: [0, 1] },
  { name: 'Right', from: [1, 0, 0], up: [0, 0, 1], across: 'Y', along: 'Z', cell: [1, 1] },
];

const element = (name, className, text) => Object.assign(document.createElement(name), { className, textContent: text ?? '' });

// What is shown says which way the axes run: a picture of it is read by one
// who was not there to turn the model.
export function draw(bytes) {
  const geometry = new STLLoader().parse(bytes);
  const scene = new Scene();
  // The faces are set back a little, so that the edges drawn in them are
  // not broken up by them.
  scene.add(new Mesh(geometry, new MeshLambertMaterial({ color: 0xa9b8c8, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 })));
  // The edges, where the model's faces meet at an angle: without them a
  // step is not seen from straight above it.
  scene.add(new LineSegments(new EdgesGeometry(geometry, 20), new LineBasicMaterial({ color: 0x222222 })));
  scene.add(new AmbientLight(0xffffff, 1.4));
  const box = new Box3().setFromBufferAttribute(geometry.getAttribute('position'));
  const middle = box.getCenter(new Vector3());
  const reach = box.getSize(new Vector3()).length() / 2;
  // The axes, from beside the model's corner of least x, y and z: at the
  // corner itself they would lie in the model's edges.
  const corner = box.min.clone().subScalar(reach * 0.12);
  const axes = new AxesHelper(reach * 0.7);
  axes.position.copy(corner);
  // They are seen through the model: an axis hidden behind it would leave
  // its name standing on the model.
  axes.material.depthTest = false;
  axes.renderOrder = 1;
  scene.add(axes);

  const canvas = element('canvas');
  const view = element('div', 'model-view');
  const labels = element('div', 'labels');
  view.append(canvas, labels);
  const renderer = new WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
  renderer.setClearColor(0xffffff);
  renderer.setPixelRatio(window.devicePixelRatio);

  // The light is with the eye, not in the scene: a side looked at from
  // behind a light of the scene's would be dark.
  const lit = (camera) => {
    const light = new DirectionalLight(0xffffff, 1.6);
    light.position.set(0.4, 0.7, 1);
    light.target.position.set(0, 0, -1);
    camera.add(light, light.target);
    scene.add(camera);
    return camera;
  };
  const free = lit(new PerspectiveCamera(35, 1, reach / 50, reach * 50));
  free.up.copy(UP);
  free.position.copy(middle).add(new Vector3(1, -1.3, 0.9).normalize().multiplyScalar(reach * 4.2));
  const controls = new OrbitControls(free, canvas);
  controls.target.copy(middle);
  controls.update();
  const sides = SIDES.map((side) => {
    const camera = lit(new OrthographicCamera(-1, 1, 1, -1, 0, reach * 4));
    camera.up.set(...side.up);
    camera.position.copy(middle).add(new Vector3(...side.from).multiplyScalar(reach * 2));
    camera.lookAt(middle);
    return { ...side, camera };
  });

  let shown = 'free';
  const label = (text, x, y) => {
    const made = element('span', '', text);
    made.style.left = `${x}px`;
    made.style.top = `${y}px`;
    labels.append(made);
    return made;
  };
  function render() {
    const [width, height] = [view.clientWidth, view.clientHeight];
    renderer.setSize(width, height, false);
    labels.replaceChildren();
    if (shown === 'free') {
      free.aspect = width / height;
      free.updateProjectionMatrix();
      renderer.setScissorTest(false);
      renderer.setViewport(0, 0, width, height);
      renderer.render(scene, free);
      AXES.forEach((name, i) => {
        const end = corner.clone();
        end.setComponent(i, end.getComponent(i) + reach * 0.78);
        end.project(free);
        label(name, (end.x + 1) / 2 * width, (1 - end.y) / 2 * height).className = 'axis';
      });
      return;
    }
    // One scale for the three, not each fitted to its quarter: they are read
    // against each other.
    const [w, h] = [width / 2, height / 2];
    renderer.setScissorTest(true);
    renderer.setViewport(0, 0, width, height);
    renderer.setScissor(0, 0, width, height);
    renderer.clear();
    for (const side of sides) {
      const [column, row] = side.cell;
      side.camera.left = -reach * 1.1 * Math.max(1, w / h);
      side.camera.right = -side.camera.left;
      side.camera.top = reach * 1.1 * Math.max(1, h / w);
      side.camera.bottom = -side.camera.top;
      side.camera.updateProjectionMatrix();
      // WebGL counts rows from the bottom.
      renderer.setViewport(column * w, (1 - row) * h, w, h);
      renderer.setScissor(column * w, (1 - row) * h, w, h);
      renderer.render(scene, side.camera);
      label(`${side.name}: ${side.across} →, ${side.along} ↑`, column * w + 8, row * h + 6);
    }
  }
  controls.addEventListener('change', render);
  const resized = new ResizeObserver(render);
  resized.observe(view);

  return {
    element: view,
    // The model as it is drawn now, with the names written on it: a
    // picture of the drawing alone would not say which way the axes run.
    toCanvas() {
      render();
      const made = Object.assign(document.createElement('canvas'), { width: canvas.width, height: canvas.height });
      const c = made.getContext('2d');
      c.drawImage(canvas, 0, 0);
      const origin = view.getBoundingClientRect();
      c.scale(canvas.width / origin.width, canvas.height / origin.height);
      for (const name of labels.children) {
        const at = name.getBoundingClientRect();
        const style = getComputedStyle(name);
        c.font = style.font;
        c.fillStyle = style.color;
        const { fontBoundingBoxAscent: ascent, fontBoundingBoxDescent: descent } = c.measureText(name.textContent);
        c.fillText(name.textContent, at.left - origin.left, at.top - origin.top + (at.height - ascent - descent) / 2 + ascent);
      }
      return made;
    },
    show(which) {
      shown = which;
      controls.enabled = which === 'free';
      render();
    },
    stop() {
      resized.disconnect();
      controls.dispose();
      renderer.dispose();
    },
  };
}
