.pragma library

// Result colours on the LuneOS light page background (Colors.text is #2a2929).
var pass = "#1e7a3e";
var warn = "#a86a00";
var fail = "#be0003";
var manual = "#2a5fa5";
var neutral = "#6f6f6f";

function color(s) {
    switch (s) {
    case "pass": return pass;
    case "warn": return warn;
    case "fail": case "error": return fail;
    case "manual": return manual;
    default: return neutral;
    }
}

function label(s) {
    switch (s) {
    case "pass": return "Pass";
    case "warn": return "Warning";
    case "fail": return "Fail";
    case "error": return "Error";
    case "manual": return "To do";
    case "skip": return "Skipped";
    default: return "Not run";
    }
}

/* the worst of a list of statuses, for an area's summary colour */
function worst(list) {
    var order = ["fail", "error", "warn", "manual", "untested", "skip", "pass"];
    for (var i = 0; i < order.length; i++) {
        if (list.indexOf(order[i]) >= 0) return order[i];
    }
    return "untested";
}
