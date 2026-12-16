<script setup lang="ts">
import RoomGate from '../../../src/widgets/room/RoomGate.vue'

const roomId = String(useRoute().params.id)
</script>

<template>
  <RoomGate :key="roomId" :room-id="roomId" />
</template>
