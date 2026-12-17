from dify_plugin import DifyPluginEnv, Plugin

# A Check Page call can wait about four minutes for its result.
plugin = Plugin(DifyPluginEnv(MAX_REQUEST_TIMEOUT=300))

if __name__ == "__main__":
    plugin.run()
