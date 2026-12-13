// Bundles just the parts of three.js that Nexus Clash uses into one classic script (window.THREE).
export {
  WebGLRenderer, Scene, PerspectiveCamera, OrthographicCamera, Color, Vector2, Vector3, Vector4, Matrix4, Quaternion, Euler, Object3D, Group, Box3,
  Mesh, InstancedMesh, Points, LineLoop, LineSegments, Line,
  BufferGeometry, BufferAttribute, Float32BufferAttribute, InstancedBufferAttribute,
  BoxGeometry, CylinderGeometry, ConeGeometry, SphereGeometry, IcosahedronGeometry, OctahedronGeometry, DodecahedronGeometry, TetrahedronGeometry,
  TorusGeometry, PlaneGeometry, RingGeometry, CircleGeometry,
  MeshStandardMaterial, MeshBasicMaterial, ShaderMaterial, LineBasicMaterial, PointsMaterial,
  HemisphereLight, DirectionalLight, PointLight, AmbientLight, Fog, FogExp2,
  CanvasTexture, DataTexture, WebGLRenderTarget, PMREMGenerator, Raycaster, Plane, Clock,
  ACESFilmicToneMapping, AgXToneMapping, NeutralToneMapping, NoToneMapping, PCFSoftShadowMap, PCFShadowMap, SRGBColorSpace, LinearSRGBColorSpace,
  HalfFloatType, UnsignedByteType, FloatType, RGBAFormat,
  AdditiveBlending, NormalBlending, MultiplyBlending, CustomBlending, OneFactor, ZeroFactor, SrcAlphaFactor, OneMinusSrcAlphaFactor,
  DoubleSide, FrontSide, BackSide,
  RepeatWrapping, ClampToEdgeWrapping, MirroredRepeatWrapping, NearestFilter, LinearFilter, LinearMipmapLinearFilter, DynamicDrawUsage,
  UniformsUtils, UniformsLib, MathUtils, REVISION
} from 'three';
export { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
export { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
export { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
export { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
export { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
export { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
export { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
