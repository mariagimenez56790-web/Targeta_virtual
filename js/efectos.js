import * as THREE from 'three';

const vector = () => new THREE.Vector3();
const arriba = new THREE.Vector3(0, 0, 1);
const limite = 150;

function crearCorazon() {
  const forma = new THREE.Shape();
  forma.moveTo(0, -0.43);
  forma.bezierCurveTo(-0.12, -0.31, -0.49, -0.05, -0.49, 0.19);
  forma.bezierCurveTo(-0.49, 0.47, -0.16, 0.56, 0, 0.29);
  forma.bezierCurveTo(0.16, 0.56, 0.49, 0.47, 0.49, 0.19);
  forma.bezierCurveTo(0.49, -0.05, 0.12, -0.31, 0, -0.43);
  const geometria = new THREE.ExtrudeGeometry(forma, {
    depth: 0.14, bevelEnabled: true, bevelSize: 0.045, bevelThickness: 0.055, bevelSegments: 4,
  });
  geometria.center();
  return new THREE.Mesh(geometria, new THREE.MeshStandardMaterial({
    color: 0xf02c64, emissive: 0x8b1239, emissiveIntensity: 0.48,
    roughness: 0.46, transparent: true, depthWrite: false, depthTest: false,
  }));
}

function crearTextura() {
  const lienzo = document.createElement('canvas');
  lienzo.width = lienzo.height = 32;
  const pincel = lienzo.getContext('2d');
  const radial = pincel.createRadialGradient(16, 16, 0, 16, 16, 16);
  radial.addColorStop(0, '#fff');
  radial.addColorStop(0.3, '#ffb4db');
  radial.addColorStop(1, 'rgba(255,80,146,0)');
  pincel.fillStyle = radial;
  pincel.fillRect(0, 0, 32, 32);
  return new THREE.CanvasTexture(lienzo);
}

export class Efectos {
  constructor(ancla, camara, izquierda, derecha, cabeza) {
    Object.assign(this, { ancla, camara, izquierda, derecha, cabeza });
    this.corazones = [];
    this.particulas = [];
  }

  posicion(hueso) {
    return this.ancla.worldToLocal(hueso.getWorldPosition(vector()));
  }

  centro() {
    return this.posicion(this.izquierda).lerp(this.posicion(this.derecha), 0.5);
  }

  haciaCamara(vista, cabeza) {
    const frente = vista.clone().sub(cabeza);
    frente.z = 0;
    return frente.lengthSq() > 1e-8 ? frente.normalize() : frente.set(0, -1, 0);
  }

  delante(punto, cabeza, frente, distancia) {
    const profundidad = (punto.x - cabeza.x) * frente.x + (punto.y - cabeza.y) * frente.y;
    return punto.addScaledVector(frente, Math.max(0, distancia - profundidad));
  }

  lanzar(nombre) {
    if (nombre === 'corazon_sube') {
      const corazon = this.corazones.find(item => item.tipo === 'entrega' && item.sube === null);
      if (corazon) {
        corazon.sube = corazon.edad;
        corazon.origen.copy(corazon.malla.position);
      }
      return;
    }
    const tipo = { corazon_aparece: 'entrega', besito: 'beso', celebrar: 'fiesta', celebrar_cierre: 'fiesta' }[nombre];
    if (!tipo) return;
    const suave = nombre === 'celebrar_cierre';
    const vista = this.ancla.worldToLocal(this.camara.getWorldPosition(vector()));
    const cabeza = this.posicion(this.cabeza);
    const frente = this.haciaCamara(vista, cabeza);
    const lado = vector().crossVectors(arriba, frente);
    const origen = tipo === 'beso' ? cabeza.clone().addScaledVector(frente, 0.16) :
      this.delante(this.centro().addScaledVector(frente, 0.15), cabeza, frente, 0.12);
    if (tipo === 'beso') origen.z += 0.02;
    if (tipo === 'fiesta') this.rafaga(origen, suave ? 26 : 90, suave ? 0.65 : 1);
    const cantidad = tipo === 'fiesta' ? 3 : 1;
    for (let i = 0; i < cantidad; i++) {
      const malla = crearCorazon();
      malla.renderOrder = 11;
      malla.visible = false;
      this.ancla.add(malla);
      const inicio = origen.clone().addScaledVector(lado, (i - (cantidad - 1) / 2) * 0.14);
      malla.position.copy(inicio);
      const direccion = vista.clone().sub(inicio).normalize();
      this.corazones.push({ malla, tipo, origen: inicio, direccion, edad: 0,
        sube: null, siguiente: 0, tamano: tipo === 'entrega' ? 0.14 : suave ? 0.045 : 0.065 });
    }
  }

  rafaga(origen, cantidad, intensidad = 1) {
    if (!this.puntos) {
      const geometria = new THREE.BufferGeometry();
      geometria.setAttribute('position', new THREE.BufferAttribute(new Float32Array(limite * 3), 3));
      geometria.setAttribute('brillo', new THREE.BufferAttribute(new Float32Array(limite), 1));
      geometria.setDrawRange(0, 0);
      const material = new THREE.ShaderMaterial({
        uniforms: { radial: { value: crearTextura() } },
        vertexShader: `
          attribute float brillo;
          varying float intensidad;
          void main() {
            vec4 vista = modelViewMatrix * vec4(position, 1.0);
            gl_Position = projectionMatrix * vista;
            gl_PointSize = clamp(22.0 / max(0.5, -vista.z), 3.0, 14.0);
            intensidad = brillo;
          }
        `,
        fragmentShader: `
          uniform sampler2D radial;
          varying float intensidad;
          void main() {
            vec4 luz = texture2D(radial, gl_PointCoord);
            gl_FragColor = vec4(luz.rgb, luz.a * intensidad);
          }
        `,
        transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false,
      });
      this.puntos = new THREE.Points(geometria, material);
      this.puntos.renderOrder = 10;
      this.puntos.frustumCulled = false;
      this.ancla.add(this.puntos);
    }
    for (let i = 0; i < cantidad && this.particulas.length < limite; i++) {
      const velocidad = new THREE.Vector3((Math.random() - 0.5) * 0.45,
        (Math.random() - 0.5) * 0.24, 0.08 + Math.random() * 0.34);
      this.particulas.push({ posicion: origen.clone(), velocidad, intensidad, vida: 0.45 + Math.random() * 0.85, edad: 0 });
    }
  }

  actualizar(dt) {
    const vista = this.ancla.worldToLocal(this.camara.getWorldPosition(vector()));
    const cabeza = this.posicion(this.cabeza);
    const frente = this.haciaCamara(vista, cabeza);
    for (const item of this.corazones) {
      const { malla, tipo, origen, direccion, sube, tamano } = item;
      item.edad += dt;
      const t = item.edad;
      const avance = THREE.MathUtils.clamp(t / 0.54, 0, 1);
      const crecimiento = 1 - (1 - avance) ** 3 * Math.cos(avance * 2.6 * Math.PI);
      const flotando = sube === null ? 0 : t - sube;
      let salida;
      if (tipo === 'entrega') {
        const espera = this.centro().addScaledVector(frente, 0.15);
        espera.z += 0.015;
        malla.position.copy(espera);
        if (sube !== null) {
          const lado = vector().crossVectors(arriba, frente);
          const destino = cabeza.clone().addScaledVector(frente, 0.18).addScaledVector(lado, 0.19);
          destino.z += 0.045 + 0.012 * Math.sin(flotando * 4);
          malla.position.lerpVectors(origen, destino, THREE.MathUtils.smoothstep(flotando, 0, 0.4));
        }
        this.delante(malla.position, cabeza, frente, 0.12);
        salida = sube === null ? 0 : (flotando - 2.4) / 0.35;
        if (sube === null && t > 4.5) salida = t - 4.5;
        if (t >= item.siguiente && salida < 0.7) {
          this.rafaga(malla.position, sube === null ? 4 : 7, 0.75);
          item.siguiente = t + 0.14;
        }
      } else {
        malla.position.copy(origen);
        if (tipo === 'beso') {
          // Desde el origen, no acumulado por fotograma (revisión de Claude: antes salía de pantalla al instante).
          malla.position.copy(item.origen).addScaledVector(direccion, 0.43 * THREE.MathUtils.smootherstep(Math.min(1, t / 1.1), 0, 1));
          this.delante(malla.position, cabeza, frente, 0.16);
          if (t >= item.siguiente && t < 0.7) {
            this.rafaga(malla.position, 8);
            item.siguiente += 0.08;
          }
          salida = (t - 0.35) / 0.85;
        } else {
          malla.position.z += t * 0.2;
          salida = (t - 0.65) / 1.25;
        }
      }
      const rotacion = new THREE.Matrix4().lookAt(vista, malla.position, arriba);
      malla.quaternion.setFromRotationMatrix(rotacion);
      malla.rotateY(0.35 * Math.sin(t * 2.5));
      const latido = tipo === 'entrega' && sube !== null ? 1 + 0.07 * Math.sin(flotando * 7) : 1;
      malla.scale.setScalar(Math.max(0.001, crecimiento * tamano * latido));
      malla.visible = true;
      malla.material.opacity = 1 - THREE.MathUtils.clamp(salida, 0, 1);
    }
    this.corazones = this.corazones.filter(({ malla }) => {
      if (malla.material.opacity > 0) return true;
      this.quitar(malla);
      return false;
    });

    if (!this.puntos) return;
    const { position, brillo } = this.puntos.geometry.attributes;
    this.particulas = this.particulas.filter(item => {
      item.edad += dt;
      item.posicion.addScaledVector(item.velocidad, dt);
      this.delante(item.posicion, cabeza, frente, 0.09);
      return item.edad < item.vida;
    });
    this.particulas.forEach(({ posicion, edad, vida, intensidad }, i) => {
      position.setXYZ(i, posicion.x, posicion.y, posicion.z);
      brillo.setX(i, intensidad * (1 - edad / vida) ** 1.6);
    });
    this.puntos.geometry.setDrawRange(0, this.particulas.length);
    position.needsUpdate = brillo.needsUpdate = true;
    if (!this.particulas.length) this.quitarPuntos();
  }

  quitar(malla) {
    malla.removeFromParent();
    malla.geometry.dispose();
    malla.material.dispose();
  }

  quitarPuntos() {
    if (!this.puntos) return;
    this.puntos.material.uniforms.radial.value.dispose();
    this.quitar(this.puntos);
    this.puntos = null;
  }

  limpiar() {
    for (const { malla } of this.corazones) this.quitar(malla);
    this.corazones = [];
    this.particulas = [];
    this.quitarPuntos();
  }
}

