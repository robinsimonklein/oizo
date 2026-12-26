<template>
  <canvas ref="canvas" />
</template>

<script setup lang="ts">
// A spectrogram drawn from its image of intensities, in the color of its text (`text-primary`…), whatever the theme.
const props = defineProps<{
  src: string;
  /** The frequency at the top of the image, in hertz. */
  maxFrequency: number;
}>();

// What is drawn: from 500 Hz, under which only the feeder's knocks and the wind are found, to 11 kHz.
const LOW = 500;
const HIGH = 11_000;

// The image holds intensities: they are drawn in the interface's color, more opaque where louder.
const canvas = useTemplateRef('canvas');
const colorMode = useColorMode();
const image = shallowRef<HTMLImageElement>();
watch(
  () => props.src,
  src => {
    image.value = undefined;
    const element = new Image();
    element.onload = () => (image.value = element);
    element.src = src;
  },
  { immediate: true },
);

const draw = () => {
  const element = canvas.value;
  const source = image.value;
  if (!element || !source) return;

  // The rows of the frequencies drawn, the highest at the top of the image.
  const top = Math.round((1 - HIGH / props.maxFrequency) * source.height);
  const bottom = Math.round((1 - LOW / props.maxFrequency) * source.height);
  const width = source.width;
  const height = Math.max(1, bottom - top);
  element.width = width;
  element.height = height;
  const context = element.getContext('2d', { willReadFrequently: true });
  if (!context) return;
  context.drawImage(source, 0, top, width, height, 0, 0, width, height);
  const pixels = context.getImageData(0, 0, width, height);

  // The color the canvas is given by its class, as the browser resolves it.
  context.fillStyle = getComputedStyle(element).color;
  context.fillRect(0, 0, 1, 1);
  const [red, green, blue] = context.getImageData(0, 0, 1, 1).data;

  const { data: values } = pixels;
  for (let index = 0; index < values.length; index += 4) {
    // Raised a little: the faint calls stay visible.
    const level = values[index]! / 255;
    values[index] = red!;
    values[index + 1] = green!;
    values[index + 2] = blue!;
    values[index + 3] = Math.round(level ** 0.7 * 255);
  }
  context.putImageData(pixels, 0, 0);
};
watch([image, canvas, () => colorMode.value], () => nextTick(draw));
</script>
