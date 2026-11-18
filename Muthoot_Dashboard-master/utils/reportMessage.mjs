export function formatReportMessage(message) {
  if (typeof message !== "string" || message.length === 0) return [];

  return message.split(" ").map((word, index) => {
    let text = word;
    let className = "";
    const separator = word.indexOf(":");

    if (separator !== -1) {
      const key = word.slice(0, separator);
      text = word.slice(separator + 1);
      let weight = "font-normal";
      let color = "text-white";

      if (key[0] === "b") weight = "font-bold";
      if (key[1] === "G") color = "text-m-green";
      else if (key[1] === "Y") color = "text-m-yellow";
      else if (key[1] === "R") color = "text-m-red";

      className = `${weight} ${color}`;
    }

    if (index === 0) text += ":";
    return { text, className };
  });
}
