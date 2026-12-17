import { ref, watch, type Ref } from 'vue'

export function usePlayback(video: Ref<HTMLVideoElement | null>, stream: Ref<MediaStream | null>) {
  const blocked = ref(false)
  let attempt = 0

  async function play() {
    const id = ++attempt
    const player = video.value
    blocked.value = false
    if (!player || !stream.value) return
    try {
      await player.play()
    }
    catch {
      if (attempt === id && player.paused) blocked.value = true
    }
  }

  watch([video, stream], play, { flush: 'post' })
  return { blocked, play }
}
