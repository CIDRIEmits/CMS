// Attach `device` and `branch` to report rows (logs, attendance).
//
// Reports store mac_id as AA:BB:CC:DD:EE:FF, but older registry records hold the
// same device without colons (or in lower case), so an exact join misses them.
// Every written form is matched; the exact ID wins when a device is registered
// more than once, so a row is never duplicated.
export const deviceAndBranchStages = () => {
  const mac = { $ifNull: ["$mac_id", "no-device-id"] };
  const bare = { $replaceAll: { input: mac, find: ":", replacement: "" } };
  const dashed = { $replaceAll: { input: mac, find: ":", replacement: "-" } };
  return [
    { $addFields: { deviceIds: [mac, bare, dashed, { $toLower: mac }, { $toLower: bare }, { $toLower: dashed }] } },
    { $lookup: { from: "devices", localField: "deviceIds", foreignField: "Device_ID", as: "deviceMatches" } },
    {
      $addFields: {
        device: {
          $ifNull: [
            { $arrayElemAt: [{ $filter: { input: "$deviceMatches", cond: { $eq: ["$$this.Device_ID", "$mac_id"] } } }, 0] },
            { $arrayElemAt: ["$deviceMatches", 0] },
            {},
          ],
        },
      },
    },
    { $lookup: { from: "branches", localField: "device.Branch_Code", foreignField: "Code", as: "branch" } },
    { $unwind: { path: "$branch", preserveNullAndEmptyArrays: true } },
    { $addFields: { branch: { $cond: [{ $eq: ["$branch", null] }, {}, "$branch"] } } },
  ];
};
