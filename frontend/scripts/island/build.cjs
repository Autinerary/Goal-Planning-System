// Rebundle the offline walkthrough in place. The HTML before the marker is
// the source for the illustrated map, styles, controls and CSP. No app config.
const fs = require('node:fs')
const path = require('node:path')
const bundle = require('next/dist/compiled/webpack/webpack.js')
const { minify } = require('next/dist/compiled/terser')
bundle.init()
const { webpack } = bundle
const output = path.resolve(__dirname, '../../public/preview')
const name = 'hurtle-3d.html'
const read = file => fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n')
const source = read(path.join(output, name))
const marker = '<!-- Standalone Hurtle prototype. All examples below are scripted, not live AI. -->'
const shell = source.slice(0, source.indexOf(marker))
if (!source.includes(marker) || shell.includes('<script') || !shell.includes("connect-src 'none'")) throw Error('Check the offline shell')
const inline = js => js.replace(/<\/script/gi, '<\\/script')
const singlePage = {
  apply(compiler) {
    compiler.hooks.thisCompilation.tap('HurtleDemo', compilation => {
      compilation.hooks.processAssets.tapPromise({name:'HurtleDemo', stage:webpack.Compilation.PROCESS_ASSETS_STAGE_REPORT}, async () => {
        if (compilation.errors.length) return
        const assets = Object.keys(compilation.assets).sort()
        if (assets.join() !== 'demo.js,engine.js') throw Error('Unexpected assets: ' + assets)
        const script = key => compilation.getAsset(key).source.source().toString()
        const vendor = await minify(script('engine.js'), {format:{comments:false,max_line_len:1100}})
        const license = read(path.resolve(__dirname, '../../node_modules/three/LICENSE'))
        if (!vendor.code || !license.includes('MIT License')) throw Error('Missing graphics engine or its license')
        const html = `${shell}${marker}
<script>
/*! ${license} */
${inline(vendor.code)}
</script>
<script>
${inline(script('demo.js'))}
</script>
</body>
</html>\n`.replace(/\r\n/g,'\n').replace(/[\t ]+$/gm, '')
        if (/([A-Z]:[\\/](?:Users|Windows)[\\/]|sourceMappingURL=|<script\b[^>]*src\s*=|process\.env\.|hurtle\.demo\.campus-cove)/i.test(html)) throw Error('Unexpected build reference')
        for (const asset of assets) compilation.deleteAsset(asset)
        compilation.emitAsset(name, new webpack.sources.RawSource(html))
      })
    })
  },
}
const compiler = webpack({
  context:__dirname, entry:{demo:'./demo.js'}, mode:'production', target:'web', devtool:false, cache:false,
  optimization:{minimize:false, splitChunks:{chunks:'all',cacheGroups:{default:false,defaultVendors:false,
    engine:{test:/[\\/]node_modules[\\/]three[\\/]/, name:'engine',enforce:true}}}},
  output:{path:output,filename:'[name].js',publicPath:'',uniqueName:'HurtleIsland'},
  performance:{hints:false}, plugins:[singlePage],
})
compiler.run((err, stats) => compiler.close(closeError => {
  if (err || closeError || stats.hasErrors()) {
    console.error(err || closeError || stats.toString({all:false,errors:true,errorDetails:true}))
    process.exitCode=1
    return
  }
  console.log(stats.toString({all:false,assets:true,warnings:true,timings:true}))
}))