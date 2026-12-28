import * as THREE from 'three';

export interface LockableTarget {
  readonly id: string;
  readonly isBoss: boolean;
  isAlive(): boolean;
  getLockPoint(out: THREE.Vector3): THREE.Vector3;
  getPosition(out: THREE.Vector3): THREE.Vector3;
}

export class CameraRig {
  public yaw = 0; // Camera sits at +Z behind FatChong, looking straight down -Z toward the Bonfire & Boss Arena
  public pitch = 0.28;
  public distance = 5.0;

  private readonly currentPos = new THREE.Vector3(0, 3, 6);
  private readonly currentLook = new THREE.Vector3(0, 1, 0);
  private readonly desiredPos = new THREE.Vector3();
  private readonly desiredLook = new THREE.Vector3();
  private readonly tempVec = new THREE.Vector3();
  private shakeTrauma = 0;
  private fovKick = 0;
  private readonly baseFov = 54;

  constructor(public readonly camera: THREE.PerspectiveCamera) {}

  public addShake(amount: number): void {
    this.shakeTrauma = Math.min(1.0, this.shakeTrauma + amount);
  }

  public addImpactKick(degrees: number): void {
    this.fovKick = Math.min(6.0, this.fovKick + degrees);
  }

  /** Keep micro-shaking the camera dynamically during hitstop freeze frames! */
  public updateHitstopShake(rawDt: number): void {
    this.camera.position.copy(this.currentPos);
    if (this.shakeTrauma > 0.001) {
      const mag = this.shakeTrauma * this.shakeTrauma * 0.42;
      this.camera.position.x += (Math.random() * 2 - 1) * mag;
      this.camera.position.y += (Math.random() * 2 - 1) * mag;
      this.camera.position.z += (Math.random() * 2 - 1) * mag;
      this.shakeTrauma = Math.max(0, this.shakeTrauma - rawDt * 1.1);
    }
    if (this.fovKick > 0.01) {
      this.camera.fov = this.baseFov - this.fovKick;
      this.camera.updateProjectionMatrix();
    }
    this.camera.lookAt(this.currentLook);
  }

  public snapTo(playerPos: THREE.Vector3): void {
    this.desiredLook.set(playerPos.x, playerPos.y + 1.05, playerPos.z);
    const offset = this.computeOrbitOffset(this.distance, this.yaw, this.pitch);
    this.currentPos.copy(this.desiredLook).add(offset);
    this.currentLook.copy(this.desiredLook);
    this.camera.position.copy(this.currentPos);
    this.camera.lookAt(this.currentLook);
  }

  private computeOrbitOffset(dist: number, yaw: number, pitch: number): THREE.Vector3 {
    const horiz = Math.cos(pitch) * dist;
    const vert = Math.sin(pitch) * dist;
    return new THREE.Vector3(Math.sin(yaw) * horiz, vert, Math.cos(yaw) * horiz);
  }

  public getForwardXZ(out: THREE.Vector3): THREE.Vector3 {
    out.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw)).normalize();
    return out;
  }

  public getRightXZ(out: THREE.Vector3): THREE.Vector3 {
    out.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw)).normalize();
    return out;
  }

  public update(
    dt: number,
    playerPos: THREE.Vector3,
    mouseDx: number,
    mouseDy: number,
    lockedTarget: LockableTarget | null,
  ): void {
    const sens = 0.0024;
    if (lockedTarget && lockedTarget.isAlive()) {
      const targetPt = lockedTarget.getLockPoint(this.tempVec);
      const toTargetX = targetPt.x - playerPos.x;
      const toTargetZ = targetPt.z - playerPos.z;
      const desiredYaw = Math.atan2(-toTargetX, -toTargetZ);
      // Shortest-angle yaw lerp
      let diff = desiredYaw - this.yaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      this.yaw += diff * Math.min(1, dt * 8.5);
      const targetPitch = lockedTarget.isBoss ? 0.25 : 0.28;
      this.pitch += (targetPitch - this.pitch) * Math.min(1, dt * 6);

      // Frame both FatChong and target
      const blend = lockedTarget.isBoss ? 0.42 : 0.36;
      this.desiredLook.set(
        THREE.MathUtils.lerp(playerPos.x, targetPt.x, blend),
        THREE.MathUtils.lerp(playerPos.y + 1.0, targetPt.y, blend * 0.72),
        THREE.MathUtils.lerp(playerPos.z, targetPt.z, blend),
      );
      const targetDist = lockedTarget.isBoss ? 6.2 : 5.2;
      this.distance += (targetDist - this.distance) * Math.min(1, dt * 4);
    } else {
      this.yaw -= mouseDx * sens;
      this.pitch = THREE.MathUtils.clamp(this.pitch + mouseDy * sens, -0.14, 1.05);
      this.desiredLook.set(playerPos.x, playerPos.y + 1.05, playerPos.z);
      this.distance += (4.9 - this.distance) * Math.min(1, dt * 5);
    }

    const offset = this.computeOrbitOffset(this.distance, this.yaw, this.pitch);
    this.desiredPos.set(playerPos.x, playerPos.y + 1.15, playerPos.z).add(offset);
    if (this.desiredPos.y < playerPos.y + 0.55) {
      this.desiredPos.y = playerPos.y + 0.55;
    }

    const smooth = 1 - Math.exp(-10 * dt);
    this.currentPos.lerp(this.desiredPos, smooth);
    this.currentLook.lerp(this.desiredLook, smooth);

    this.camera.position.copy(this.currentPos);
    if (this.shakeTrauma > 0.001) {
      const mag = this.shakeTrauma * this.shakeTrauma * 0.40;
      this.camera.position.x += (Math.random() * 2 - 1) * mag;
      this.camera.position.y += (Math.random() * 2 - 1) * mag;
      this.camera.position.z += (Math.random() * 2 - 1) * mag;
      this.shakeTrauma = Math.max(0, this.shakeTrauma - dt * 2.6);
    }
    if (this.fovKick > 0.01) {
      this.fovKick = Math.max(0, this.fovKick - dt * 16.0);
      this.camera.fov = this.baseFov - this.fovKick;
      this.camera.updateProjectionMatrix();
    } else if (Math.abs(this.camera.fov - this.baseFov) > 0.01) {
      this.camera.fov = this.baseFov;
      this.camera.updateProjectionMatrix();
    }
    this.camera.lookAt(this.currentLook);
  }

  public projectToScreen(worldPos: THREE.Vector3): { x: number; y: number; visible: boolean } {
    const v = worldPos.clone().project(this.camera);
    const visible = v.z >= -1 && v.z <= 1;
    return {
      x: (v.x * 0.5 + 0.5) * window.innerWidth,
      y: (-v.y * 0.5 + 0.5) * window.innerHeight,
      visible,
    };
  }
}
