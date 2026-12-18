<template>
  <tr
    :class="`bg-new-blue/10 rounded-lg border-b-4 border-white/10 hover:bg-new-blue/20`"
  >
    <td class="py-3 capitalize text-center font-light">
      {{ moment.utc(item.day).format("DD MMM YYYY") }}
    </td>
    <td class="py-3 capitalize pl-8">
      {{ item.mac_id }}
    </td>
    <td class="py-3 capitalize pl-8 text-center">
      {{ branch || "--" }}
    </td>
    <td class="py-3 capitalize text-center font-light">
      <!-- After a panel restart the recorded time is the restart, not the real opening. -->
      <span
        v-if="item.possibleRestart"
        class="text-m-yellow font-medium"
        :title="restartTitle"
      >Possible restart</span>
      <template v-else>
        {{
          item.checkIn
            ? moment
                .utc(item.checkIn)

                .format("h:mm A")
            : "--"
        }}
      </template>
    </td>
    <td class="py-3 capitalize text-center font-light">
      {{
        item.checkOut
          ? moment
              .utc(item.checkOut)

              .format("h:mm A")
          : "--"
      }}
    </td>
    <td class="py-3 capitalize text-right pr-16">
      {{
        item.duration && !item.possibleRestart
          ? item.duration
            ? dateFormat(item.duration)
            : "Unknown"
          : "--"
      }}
    </td>
  </tr>
</template>
<script setup>
const { item, branch } = defineProps(["item", "branch"]);
import moment from "moment-timezone";

const restartTitle = item.checkIn
  ? `Panel restarted around ${moment.utc(item.checkIn).format("h:mm A")}. The actual opening time is unknown.`
  : "Panel restarted. The actual opening time is unknown.";

function dateFormat(time1) {
  let dateList = [];
  let hh = time1 / 1000;
  let yrr = Math.floor(hh / 31104000);
  if (yrr) dateList.push(yrr + (yrr === 1 ? " year" : " years"));
  let months = Math.floor(hh / 2592000) % 12;
  if (months) dateList.push(months + (months === 1 ? " month" : " months"));
  let days = Math.floor(hh / 86400) % 30;
  if (dateList.length < 2 && days)
    dateList.push(days + (days === 1 ? " day" : " days"));
  let hours = Math.floor(hh / 3600) % 24;
  if (dateList.length < 2 && hours)
    dateList.push(hours + (hours === 1 ? " hour" : " hours"));
  let mints = Math.floor(hh / 60) % 60;
  if (dateList.length < 2 && mints)
    dateList.push(mints + (mints === 1 ? " minute" : " minutes"));
  let minutes = Math.floor(hh % 60);
  if (dateList.length < 2 && minutes)
    dateList.push(minutes + (minutes === 1 ? " second" : " seconds"));
  dateList = dateList.join(" ");
  return dateList ? dateList : "1 second";
}
</script>
