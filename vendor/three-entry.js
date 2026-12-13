// Bundles just the parts of three.js that Nexus Clash uses into one classic script (window.THREE).
export {
  WebGLRenderer, Scene, PerspectiveCamera, Color, Vector2, Vector3, Matrix4, Quaternion, Euler, Object3D, Group,
  Mesh, InstancedMesh, Points, LineLoop, LineSegments, Line,
  BufferGeometry, BufferAttribute, Float32BufferAttribute, InstancedBufferAttribute,
  BoxGeometry, CylinderGeometry, ConeGeometry, SphereGeometry, IcosahedronGeometry, OctahedronGeometry,
  TorusGeometry, PlaneGeometry, RingGeometry, CircleGeometry,
  MeshStandardMaterial, MeshBasicMaterial, ShaderMaterial, LineBasicMaterial, PointsMaterial,
  HemisphereLight, DirectionalLight, PointLight, AmbientLight,
  CanvasTexture, WebGLRenderTarget, PMREMGenerator, Raycaster, Plane, Clock,
  ACESFilmicToneMapping, AgXToneMapping, NeutralToneMapping, NoToneMapping, PCFSoftShadowMap, PCFShadowMap, SRGBColorSpace, LinearSRGBColorSpace,
  HalfFloatType, UnsignedByteType, AdditiveBlending, NormalBlending, DoubleSide, FrontSide, BackSide,
  RepeatWrapping, ClampToEdgeWrapping, LinearFilter, LinearMipmapLinearFilter, DynamicDrawUsage, MathUtils, REVISION
} from 'three';
export { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
export { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
export { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
export { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
export { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
export { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
