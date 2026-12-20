// 每个独立的加载任务各用一份。即使请求无法取消，返回后检查 signal.aborted 也能丢弃旧结果。
export function latestRequest() {
  let controller
  return {
    begin() {
      controller?.abort()
      controller = new AbortController()
      return controller.signal
    },
    cancel() {
      controller?.abort()
      controller = null
    }
  }
}
