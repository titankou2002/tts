function checkApiKey(e) {
  _requireSystemContext_(e);
  var key = PropertiesService.getScriptProperties().getProperty('VISION_API_KEY');
  if (key) {
    Logger.log("VISION_API_KEY: 已設定");
  } else {
    Logger.log("VISION_API_KEY: 尚未設定");
  }
}
