/** The cameras that sit on the learner's car, by their names in the scene. */
export const DRIVER_CAMERA = 'driver-camera';
export const REVERSING_CAMERA = 'reversing-camera';
export const mirrorCamera = (id: 'rear' | 'left' | 'right'): string => `mirror-${id}-camera`;
/** Those that look back over the car. */
export const REAR_CAMERAS: readonly string[] = [
  mirrorCamera('rear'), mirrorCamera('left'), mirrorCamera('right'), REVERSING_CAMERA,
];
