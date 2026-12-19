export function tableCameraEase(progress: number) {
  return progress * progress * (3 - 2 * progress);
}
