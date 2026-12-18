<template>
  <div class="w-full flex">
    <div class="flex flex-col w-1/2 ml-16 pr-4 py-4 border-b-2 border-white/10">
      <span class="font-montserrat font-semibold text-xl">Branch Address</span>
      <span class="opacity-80 font-light">Enter the branch address</span>
    </div>
    <div
      class="flex flex-col w-1/2 py-4 border-b-2 border-white/10 pl-4 mr-16 gap-2"
    >
      <CommonText
        @change="(value) => emit('update', value, 'Building_Name')"
        :title="'Building Name'"
        :data="data.branch?.Building_Name"
        :placeholder="'Kadavanthra'"
        class="w-full"
      />
      <div class="flex w-full">
          <CommonText
            @change="(value) => emit('update', value, 'City')"
            :title="'City'"
            :data="data.branch?.City"
            :placeholder="'Kadavanthra'"
            class="w-1/3 mr-2"
          />
          <CommonText
            @change="(value) => emit('update', value, 'Post_Office')"
            :title="'Post Office'"
            :data="data.branch?.Post_Office"
            :placeholder="'Kadavanthra'"
            class="w-1/3"
          />
          <CommonText
            @change="(value) => emit('update', value, 'Branch_Locality')"
            :title="'Branch Locality'"
            :data="data.branch?.Branch_Locality"
            :placeholder="'EKM'"
            class="w-1/3 ml-2"
          />
      </div>
      <div class="flex w-full">
        <CommonText
          @change="(value) => pincodeHandle(value)"
          type="number"
          :title="'Pincode'"
          :data="data.branch?.Pin_Code"
          :placeholder="'KOD'"
          :validation="validate.pincode"
          :errorMessage="errorMessage.pincode"
          class="w-1/4"
          ref="pincodeRef"
        />
        <div class="w-3/4 flex">
          <CommonText
            @change="(value) => emit('update', value, 'District')"
            :title="'District'"
            :data="data.branch?.District || data?.District"
            :placeholder="'Ernakulam'"
            :disabled="!manualAddress"
            class="w-1/2 ml-2"
            ref="district"
          />
          <CommonText
            @change="(value) => emit('update', value, 'State')"
            :title="'State'"
            :data="data.branch?.State || data?.State"
            :placeholder="'Kerala'"
            :disabled="!manualAddress"
            class="w-1/2 ml-2"
            ref="state"
          />
        </div>
      </div>
      <span v-if="lookupNote" class="text-xs text-yellow-500">{{ lookupNote }}</span>
    </div>
  </div>
</template>
<script setup>
import { useNotificationsStore } from "@/store/notifications";
import { lookupPincode } from "~/utils/pincodeLookup.mjs";
const { data } = defineProps(["data"]);
const emit = defineEmits(["update"]);
const pincodeRef = ref(null);
const district = ref(null);
const state = ref(null);
// District and State are filled automatically from the pincode lookup. When the
// lookup has no record of the pincode (or cannot be reached) they become
// editable so the branch can still be registered.
const manualAddress = ref(false);
const lookupNote = ref("");
let lookupId = 0;
const notification = useNotificationsStore();
const { add } = notification;

const validate = ref({
  pincode: function (value) {
    return /^[0-9]{6}$/i.test(value) ? true : false;
  },
});
const errorMessage = ref({
  pincode: "Invalid pincode format",
});

if(data && data.branch?.Pin_Code && (!data.branch?.District || !data.branch?.State)) {
  pincodeHandle(data.branch.Pin_Code);
}

async function pincodeHandle(pincode) {
  const id = ++lookupId;
  if (pincode === null) {
    manualAddress.value = false;
    lookupNote.value = "";
    emit("update", null, "Pin_Code");
    emit("update", null, "District");
    emit("update", null, "State");
    return;
  }
  if (!(pincode > 99999) || isNaN(pincode)) {
    return;
  }

  const result = await lookupPincode(pincode, (url) => $fetch(url, { timeout: 8000 }));
  if (id !== lookupId) {
    return; // a newer pincode was entered while this lookup was running
  }

  if (result.status === "found") {
    manualAddress.value = false;
    lookupNote.value = "";
    district.value?.edit(result.district);
    state.value?.edit(result.state);
    emit("update", pincode, "Pin_Code");
    emit("update", result.district, "District");
    emit("update", result.state, "State");
    return;
  }

  // Not found or lookup unavailable: the pincode itself is still accepted.
  manualAddress.value = true;
  lookupNote.value =
    result.status === "failed"
      ? "Could not look up this pincode right now. Please enter District and State."
      : "This pincode was not found automatically. Please enter District and State.";
  district.value?.edit("");
  state.value?.edit("");
  emit("update", pincode, "Pin_Code");
  emit("update", null, "District");
  emit("update", null, "State");
}
</script>
