import {createServer} from 'node:http';
import {randomBytes,createHash,timingSafeEqual,scrypt} from 'node:crypto';
import {promisify} from 'node:util';
import {lstatSync,readFileSync,openSync,closeSync,writeFileSync,fchmodSync,fstatSync,fsyncSync,renameSync,unlinkSync,constants as fsConstants} from 'node:fs';
import {dirname,basename,join} from 'node:path';
import {Readable} from 'node:stream';
import {pipeline} from 'node:stream/promises';
import {pathToFileURL} from 'node:url';
import backend,{researchLocal} from './backend.mjs';
import {Db} from './sqlite.mjs';

const HOST='rodniy.com',ORIGIN='https://'+HOST,BASE='/family/';
// Rendered from the existing header mark; no external or personal assets.
const SITE_ICONS=new Map([['/favicon.png',Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAEAAAABACAMAAACdt4HsAAACoFBMVEVMaXE1ab0zar41ar4qVao1ar0zZsw0ab00ar40ab41ab40ar00ab00ar40ab0zar41ab00ab01ar81ar41ab0zZsE5aLk3brw0ab81ar01ab01ar00ar01ar4AAP80ar01ab40ar40ar00abszbb01ar00ab03Z781ar81ab41aL41a780ar0xar02ab40ab02aL01ar00abs2ab01a7s2aL80ab01ab41a780ab41ar40ab81aL0zar00ab40ar01ar41ar40a781ab3///81ar68zem+z+o2a779/v77/P7A0Ov5+v07b8BulNCDpNf5+/3s8flWg8k3a787bsA3bL/1+Pw9cMFSgMd0mdLB0euiuuGyxub6+/1ii81FdsP09/vA0eulvOLC0uvT3vFzmNLq7/ivxOXO2+9IeMSwxea2yefu8vn9/v97ndR7ntVsk9BgisxficxUgcifuOBeiMtdiMvu8/q4y+jt8vnz9vuxxuaRrtxEdcNTgMjx9frj6vY8b8Bhi8yWst13mtP8/f5Sf8c+cMGGptimvuJoj86Prdvv8/rU3/G1yeeatd+swuRahcrE1Ozx9PpNfMa7zelDdcOctt9OfMZYhMmdt9/q8Phpkc/p7/irweRKesXX4fK3yujZ4/NRfsd4m9Ph6fV1mdN6ndRXg8nf5/Vch8qtwuTn7feEpNeCo9dsktDo7vj9/f6Vsd2Hptjy9vvl7Pbk7PZ4nNSgueCFpdhZhcrD0+yhueGuw+VMe8WLqtqKqdny9fv2+fyQrdvT3/GTsNyOq9ukvOJwldG0x+fa5PONq9rb5fS/0OqXst5mjs5ZhMlCc8JBc8JkjM1bhso4bL+BotbP2++ju+F/odbw9PpGdsPI1u3H1u3X4vLY4vKyYaywAAAARHRSTlMAyDf1Bv4F9rno9Pfn6ctnxLwYtvMZFhdE6+pWx+EB36KhYiIj4mEgYOBfZKAfY59C5jVGOTg65TRmW1xaWcZdyslYw6F5FHYAAAAJcEhZcwAAbroAAG66AdbesRcAAAOuSURBVFjD7Vf1XxRBFF9AEBUFBZUQwULK7q43eN6BdKN0o4IYdAhiASYgYHd3d3d3+6/4duE27nYu9me/n/t85u2L783OvJl9j2HEGGrv2culB6Giq8vsQVOGMBR0GTyAmISZXl1kwgdOG0ZMhvt0vfi+vYlZsO0jjR/fk5gJO0tx/DgrYja6Owvxlt2JAlhN1Mb3tyOK0K1v5/r3Jgph20EwS6T6+USTtm1znbx/zOZtaZqXiSLNXC5/RPu/PglYqOMj9cM/P13LGZOCBZ2PDRIMFp4fgxZFKt14VRNvLBO03khgwT8VLEBr1pZUNQ7XdQkusjOL2/IVhwUrea0Dnh/B5ybAonQctxYDnAuXxodnAIS+QyF2EUAcr7YeztjzD9EhACs46Sr+zUopQQGqajnpFkBgNa/3Yzx5uRB91nBSEL7LUinBMpx5BCctRrcYXu/P9OLlCtMJKni9BePKy9X4Ctc46Sj6rJISLEfVIU6Kx1cIErKREd0/qbiIsTieyAM4pbOP4bsBim+gUIt7lCy6oxjxv7DbWFV5mU2YYN1tXM9u45XKKhzOi2cnJiBlfK7s10+kIt64idAISHBJRyqvkEnlyHg1Z7x0htAJSHkNuuQelD9MdblovFBODBGQRPRZSDu+C9GYSAwTrEOfWBrBETRGGyEgapkd0OI0QAgxRnAYYA+N4CTAcaMECQB5QfLxEaEAOUYJ2IVKkSfYgKZ8owSqA+jW1Kof3hqAhn3EKAE5FsWmS3uWJkAETVY7q40KM4GA7FoNFKzeSEwhIHcyQ+TCA2/vJaYRENKc3pbJTR1vwgxOyGxJb5Z1ZQx/e+YDzDfs8Z/AGMHOvwB/digmKEztSIC4GGUE+UnaFCo5q4Tg0wMMXcL9IGqr+QSqRxiYkx0Wll2KQprKbIKNwr3A3gNvqQS00joF4EfnBbpuO8A3WvnN0ErUZFEGvAbQ0Eo90eddil8AjVq5EeA3xc2CGUSxPAd4oZVfASRQ3EaJShwpvgifqGcofqe4jWSGUCzv7wPUL2alj/UA2z/Ie1mPYBham3KXLeg0mx4ms1XDPYrTPKwTvWg7nCBch6U0H1+21HWn5eKbwM7btIaWhx5sqctMpZ/mtobQ0IYW+nl26yjXbZWW+46dDUe/MQobDr7xGuukqOWZIDRNzgqaJqfR4rbN0uy2adJkaePY38yVdOyn17vO8DE93MNNrvm28XawNiXa2sHXhtbAD/fzn+Pa1UD739Ni1MgRkpB/TEAyrpZ8qXAAAAAASUVORK5CYII=','base64')],['/apple-touch-icon.png',Buffer.from('iVBORw0KGgoAAAANSUhEUgAAALQAAAC0CAMAAAAKE/YAAAAC3FBMVEVMaXE0ar40ab45aLk1ab4qVao1ab0AAP89Y501ar4zZsw0ar00ab41ar02ab81ab41ab40ar41ar4/f78yZrw1a8A0ar40ab41ab00ar40ab00aL40ar01ab00ab01ar00ab00ar40ab41ar40ab00ar0zar00ab01ar04ccY0ab40ab0wbcI0ar40ab00ab40ab40ar4zarw0ab41ab04Z7w1ar01ab41ab41ar41ar00ab41ab41ar42ab00ar4zZrI0ar4zar81ab43brw0ar00ab01ab00aL41ar00ar0zaLw0ar40ab41ab41ar02bMEzar02ab0kbbY1ar4uc7k0abs2aLw0ab01ar7////J1+7I1u02a75jjM2Co9f9/f79/v7O2+9FdsP5+/3+/v9CdMI3a784bL9Bc8JOfMbv8/pHd8Q7bsDy9fuVsd1hi8x0mdPT3/E/ccGtw+Vch8s6bsDw9Pqpv+P5+v1AcsKju+HB0eubtd/N2u9ii83i6falvOKpwONIeMSJqNnl7PeAotb6+/1wltE+cMG2yejp7/jy9vtCc8Kdt99/oNaswuSNq9tsktCSrtzP2+/8/f73+fzf6PXH1u28zemPrdvq8Pjr8Pns8fn4+v12mtPe5vS4y+jP3PBhiszx9PrV4PHX4vLg6PWDpNdulNBKecW9zuqLqtrc5fRnj85diMuTsNzm7feGptiDo9ekvOKuw+XL2O7b5PPa5PNEdcPK2O71+PxXhMmov+Nqkc9ahcrm7PdkjM20x+dGdsOdt+B8n9Vljs5TgchPfcbR3vByl9KZtN57ntW/0Oo5bb+EpNft8vl6ndTM2u9DdcNVgsi5zOnn7fdJecS8zuqwxeZRfsenvuM8b8Hb5fSQrdtokM/I1+1Me8WHp9nj6/ZSf8e+z+qyxubD0+x9oNWHptjk6/bh6fWUsN1ZhMlficzz9vtSgMd5nNTi6vaWst0IdjUoAAAAWXRSTlMA7f0W+AbEAQL5Be7G/hD0tYj1BB4c0eyF3hNrOPNM68iYT4tntES8aQmaqxWis7mS8mx+wBuQQnuxgTKOyV7NCp08kxeJy+9SlYQ1rm/g0yEZVQfKCyI9OjUyez0AAAAJcEhZcwAAbroAAG66AdbesRcAAAmVSURBVHja7Z3nfxRVF8cncRMSEiAhhYTQIoQgHakCKqKIvbezsKSQShJSMBBQCM1AiJAoBAhSBDEgRRQQEAEliiD4CDyKYnksj73r8/wDLtG9M7s7e+fOvWc2N3z2vODF3MnvfHeZveXcO+coCru1ie2ddGNUZHxiRDggWXhEYnxk1OCk3rFtFHwLGT90WEew0DoOGzq+LSZx56sHdQA/WIdBSZ2RvuNu/cLBbxacet1VwshXRAeBny0o+goh5JuiO0ILmC05jhv53r7h0EJmS+b7tsOu6wQtaBPvDDPPPOZaaGG7vovZLmNsMLS4Bfc01XHHRoIUdvND7MxXRoAkNvE+1inGhHYgjbVLYJqUhN0AUtkAhgd7XApIZgPHGTG3DwXpLLQ9nfkqCZkBejxIY24bBVLawBhKv3EDSGoDfPchE0BaS/DF3K2dvNDtrvQxdgeBxBZxj+6PMBKktmtDdKDHguTW05v59mDZoYO95tdhrHP+oh1FuCzsgtd7rmWuZvijN/ft3F1gt9sLdu9Mm4rBa1awj8eye6LRHzg2rUq3q5aeWSpIzCEY4b7a7Wt0f8kqu6eVvSjCzCWYrGWOM4gVzPzYrmevzORF5hS0DddADzZ49rbY9S2T89HmFhyriX3R40in3rD7siem8TDzC3ZUn+po6o0z/mP3bc/OMc8sIkgmTiHUUFLu43aaPZ5rlllIMMg1mN9C9bHSTrd1ZqHFBF2zvWtoN736pFZwzYJd7+5asE17aXqOOWZBwX7/xPmp/d0CjdyB51ydbKbm6mPmoAUFw//eK0ii3bMjSx2zVmquv5RBrs9eZIZZWLBXM/Qg2i2L1S8gza0hTW34rxloYcGo5r6Dugc0mSgd9WhZSFrWmoEWFux6KeL0MO2O/CUuoQLP/jN/lqupfjk7M4LgpWn1UNoNT5NPP9erbQVpe4EdGkFwlBN6GO0G9UF73autnLQ9xQ6NIJjqDNBQ5x3FLpksh/eE+DWOTg9BsGsbJZbqg/w43tBpnO9qfJQdGkNwuNKb2l7hknkZCRpDcKTB4lDGx8O5VLyR2l5FfhvlXm17eH6IGIIjlChobV0epCiRjGOB19xrORkLsubwDC78gqHK3ayj7kKPljrRYZxbMF65i3N+s11t+BFlwsQumKgYxHc/mk2kMjQzSUcx79QUQbC7YnQ6Yr92gV8JULinEGDKFv5FgLigTTHy8f507VLo5RrnPzUfai9tNbncQhA0hIZ1BuvQp8CkiQsaQzsaqC7+ZTqEIC6oMMRWDlJcHKrmCNaICiosUawnsMNigoIs0DA104eLeZwBSEFBhS0y+6ieh+y697hDvUKCCqOX57y/m7K3RYLqIoIKs5fSeW67DfNEty8EBBUzT+JbxMVbrwKC8QqagYYpxMcUQDFOwQC0lNCVxMdxHOjjRLDSMmg1BPQFDvQxyjIXC/oD4mMpDvRSIviBZdDTiI8fcKBrieA0y6CLsl0+XsKB/oUM4EWWQUMB2Q/GgX6FBKvBOuhGMk3AgS5z6TVaCN1EwinVGMzVZNOoyULodbjdx1LOHVSFczBYhgG9mXOENQedR3ZbNxaKMxeSuM2TeRZCw0Xy3VSIQ5MAu/0iWAm9SY1pvS3KXKmuAUothc5bTxw985UY8w41rHTuPUuhYa66QJr/iQjzN/PtlPg6LrS6rer8+VQ5eJEdVb+rOrPyLYaGz7Xr58bzXMchi843alU+B6uh88rclv1bL5wtN3XQbWb52Qtb3SMHeZZDw8nVXgGLcwfLJjFZ2cFzXn+8+iRYDw2n0+2Iln4a/AENe7PxmLP3gn+g4cQSLOasE+AvaHixBoe5hu+MLR805CzDYF62HPwJ7Yx6HhZF3sJ9lJkb2hkealrNT7y6qZLfswC0c/OktG5bhnngjG11pTNE/ApBN6/zSmqLKzY3rHUbRMgEZZbb5bUNmyuKa0uE15fC0EDdtZ9siXwAOgAdgA5AB6AD0AHoAHQAOgB9GUMvOkEW6zUnClsDdN67X7qtwNInn8+THDp3n87ptZ/SHDJDHynTX8q+c0Re6O0bfUYM0iSFdsylxQ2OOqSErqNHO+pkhF5hFKOZKx/0acOgdfYm2aCnub3ua9/Q/JPcuMHt4vSvJIPWvgue0VAJOSu//XZlDky5qP0P2CkX9NMatPluRwqOf61p+kIq6Hkq2GGP14HyD2heuZYJeo/m2LbXduhnmkwe5RJBq4cganSOmheqpwA+xYHGSF3qUHsJ3W7tT/XoAgazTcFIc3WEQD2v/6Ea+U46gq/XoO5CUNnr4x0ynZfJ9iK4SzR6tY/JPiU99Pv6N0wl64IFCO7iFYyMYt+TNCi+7lhDUo4guAtVMHIRbjFEIh9rFYK7gQYvBrPZIcPTemSD9xCCuxFM+bmM7HkX0gVfdzRgHlLtY/CyO5uRgTrT8AH6EsHdSIO0AmxG/vOn5xqdnGxCcDdcaYOQl/7/pBv+Tf+GEnJDsbg3ZwIHeqoMMHk6d6HR8vEFcW+pRklJ2GxOPQkV6EbBPiKhhfoZ4t4uJSUZj/CU/Zt+RFk9cnwYwVkXw0Q7bLZPnTHXAiV7ir1K3NeQtoYpjdhshvpa9RKvM+xL1WNaWxGejhTj5FFg+txs/WL3pl31atsZBFd/J4/qbBNXyinQLF8naXLovH5AG1jIF/f0T5ou5Q6Ez1/lFpaZtP0b5zCT+8fZw24hnFoER/2YUs8xrrg8k+DNXr8+y/M1dowYpCv1XEh3BLGcr43CYv9bjuCmUwhbOkVG+2QDnbngJIaX29TKOCh1cX5dT2N+BmUzoEN/Nd3mCJRwxKlnfTPvPgXYmZHjbCiS1d/5Yv64GqfMy73aFLLJgBSI/FkPedsxJPlb3UsRYZXoyKta45WptBZrIzGov3ta5CRAs5IKDfeaoyV4yr08k2b3AERbdGzxmf37zyw+tghT9WavAkBj5E9Pfrt3UvWeskNH62SvjwmVm7mHbl2XuE4yM0fEXj5lJBQlQV7o0a2wNEpfWlGlO+Rkviam9ZX7iRx3+RVWUpT7+0n3bDCUpgzrKxfzgBimsmwJMpVlG81aK7abNIV/OnVjL9sXJ8nP8YF7zBRIbNtThqKO0TGKORsT2erKZzYXKu3eksgRPIVKL612k20thWy7tT9/veDRQ1oCucPg4UI1g/sn+H1p0P028arSYb0H+LHWsW3gfSE4hbDb94rq6g/iISm92iuIFvPIqFRLwbumjuoSo1hgcSP7DI4KjU8MwitHH5QYH5oyos9IU2Wv/wIaQjwNhsbKfwAAAABJRU5ErkJggg==','base64')]]);
// Versioned, path-scoped URLs. Keep earlier PNG aliases for older cached
// family pages without ever touching the root site's favicon.
SITE_ICONS.set('/family-tree-v2-64.png',SITE_ICONS.get('/favicon.png'));
SITE_ICONS.set('/family-tree-touch-v2-180.png',SITE_ICONS.get('/apple-touch-icon.png'));
SITE_ICONS.set('/family-tree-v2.ico',Buffer.from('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NfnPdDr/vWk1gAAAAAC/Zzcgvmo19MFrNv29ajX+vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75rNv+8ZS7/4Lif///////////////////////guJ//vGUu/75rNv++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vWo1/sFrNv3AazXzv2cvIL1oNITIcDj/vWo0/L5qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf+/bDj/umEp/9Wfff//////8NzP/86OZv/Ojmb/8NzQ///////Vn3z/umEp/79sOP++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vWo0/MhwOP+8aTSDvWk1zsRtN/6+aTX9vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/79rNv+7ZC3/8d/T//v28//Cc0H/uV8m/7lfJv/Cc0H/+/bz//He0/+7ZC3/v2s3/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++aTX9xG03/r5pNc2+ajTxwGs1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo0/75pNP/47+r/9Obd/7tjK//AcD3/wHA9/7tiK//05t3/+O/p/75pNP++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf/AazX/vmk08b1qNf6+ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf+/bDf/u2Iq/+3Wx//9+/r/yIBU/7hbIv+4XCL/yIFU//37+v/t1sf/u2Iq/79sN/++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++aTX9vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/79sN/+7Yyv/zo9n///////58ez/4ryl/+K8pf/58ez//////86OZ/+7Yyv/v2w3/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/79rN/+7Yyv/1Z57//nz7v////////////nz7v/Vnnz/u2Mr/79rN/++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/79sN/+6Yir/wXA9//fs5P/37OT/wXA9/7piKv+/bDf/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo2/79sOP+/azf/vmo1/79sOP+8ZS7/9unh//bp4f+8ZS7/v2w4/75qNf+/azf/v2w4/75qNv++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75rNv++aTT/umAo/7tiK/+9ZzH/vWcx/7xlLv/16eD/9eng/7xlLv+9ZzH/vWcx/7tiK/+6YCj/vmk0/75rNv++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++azb/vWcx/79sN//Zp4j/7dbH//Xo3//26uL/9enh////////////9enh//bq4v/16N//7dbH/9mniP+/bDj/vWcx/75rNv++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vms2/71oM//Abzv/8NzP///////+/fz/9uvj//bq4v/26uP/9OXb//Tl2//26uP/9uri//br4//+/fz///////Dc0P/Abzv/vWgz/75rNv++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf+/bDj/umAn/+C5oP//////4Lif/8BvO/+9aDP/vWcy/71nMf+9aDP/vWgz/71nMf+9ZzL/vWgz/8BvO//guJ7//////+C5oP+6YCf/v2w4/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo2/75qNP++azb/+O/p//br5P+8ZS7/vGYv/75rNv++ajX/vmo1/75qNf++ajX/vmo1/75qNf++azb/vGYv/7xlLv/26+T/+O/p/75rNv++ajT/vmo2/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++azb/vWkz/8FwPf//////6Mu5/7lfJv/Abzv/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf/Abzv/uV8m/+jLuf//////wXA9/71pM/++azb/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75rN/+5YCb/y4he//78+//s1cX/vmk0/7xlL/+/azf/vmo1/75qNf++ajX/vmo1/75qNf++ajX/v2s3/7xmL/++aTT/7NXG//78+//LiF7/uWAn/75rNv++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf+/azf/u2Ms/9yukf/////////////////26eL/yIFU/7xkLv+/azf/vmo1/75qNf++ajX/vmo1/79rN/+8ZC7/yIFU//bp4v/////////////////crpH/u2Ms/79rN/++ajX/vmo1/75qNf++ajX/vWo1/r5qNf++ajX/v2w3/7tjLP/NjGP///////Pk2//WoH//3rOY///////z5Nr/vWgy/75qNf++ajX/vmo1/75qNf++ajX/vmo1/71oMv/z5Nv//////96zmP/WoX//8+Xb///////MjGP/u2Ms/79sN/++ajX/vmo1/75pNf2+ajTxwGs1/75qNf+/bDj/uV8m/+K9pf///v7/yYNW/7hdI/+3WiD/47+o///////Jg1f/u2Qt/79rN/++ajX/vmo1/79rN/+7ZC3/yYNW///////jv6j/t1og/7hdI//Jglb///7+/+K+pv+5Xyb/v2w4/75qNf/AazX/vmk08b1pNc7EbTf+vmk1/b9sOP+5Xyb/4r2l///+/v/Jg1b/uV4l/7hbIP/jv6j//////8mDV/+7ZC3/v2s3/75qNf++ajX/v2s3/7tkLf/Jg1b//////+O/qP+4WyD/uV4l/8mCVv///v7/476m/7lfJv+/bDj/vmk1/cRtN/6+aTXNvWg2hMhwOP+9ajT8v2w3/7tjLP/NjGP///////Pk2//RlG7/262Q///////z5Nr/vWgy/75qNf++ajX/vmo1/75qNf++ajX/vmo1/71oMv/z5Nv//////9utkP/RlG7/8+Xb///////NjGP/u2Ms/79sN/+9ajT8yHA4/75pNIO/Zzcgv2o19MFrNv29ajX+v2s3/7tjLP/crpH/////////////////9enh/8iBVf+8ZC7/v2s3/75qNf++ajX/vmo1/75qNf+/azf/vGQu/8iBVP/16eH/////////////////3K6R/7tjLP+/azf/vWo1/sFrNv3AazXzv2c3IAAAAAC9aDWBz3Q6/71pNfm+ajX/vms2/7tiKv/Hf1L/1Z99/9KWcf/Abzz/vGQt/79rN/++ajX/vmo1/75qNf++ajX/vmo1/75qNf+/azf/vGQt/8BvPP/SlnH/1Z99/8d/Uv+7Yir/vms2/75qNf+9aTX5z3Q6/71qNYEAAAAAqlVVA6pVKga+aTTBzXI6/71pNfm9ajX+v2w3/7xlLv+6YCf/umEp/71pM/+/azf/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf+/azf/vWkz/7phKf+6YCf/vGUu/79sN/+9ajX+vWk1+c1yOv++azTBqlUqBqpVVQN/fwACAAAAALRpLRHBbDa/z3M6/8BrNv+9ajT8vmo2/b9sOP6/bDj/vms2/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++azb/v2w4/79sOP6+ajb9vWo0/MBrNf/Pczr/wWw2v7RpLREAAAAAf38AAgAAAAD//wABAAAAAJlmMwXBbDWBw2027shwOP/EbTf/wGs2/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/wGs2/8RtN//IcDj/xG027sJrNoKZZjMFAAAAAP//AAEAAAAAAAAAAAAAAAD//wABAAAAAAAAAAC9bTMjxGs2gsFrNsrAajXvvWo1/r5qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/71qNf7AajXvwWs2ysJtNoO4ajEkAAAAAAAAAAD//wABAAAAAAAAAAAoAAAAMAAAAGAAAAABACAAAAAAAAAkAADEDgAAxA4AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAD/AAABqlVVAwAAAAAAAAAAw2o1K8FtNnm/ajW6wGs14L1pNPa+ajX+vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/r1pNPbAazXgv2o1usFrNHnAazgtAAAAAAAAAACqVVUD/wAAAQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAP9/AAIAAAAAAAAAAMFqNT7DbDWwwWw29chvOP/Gbjf/wmw2/79rNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/79rNf/CbDb/xm43/8hvOP/BazX2w2w3sL5pND8AAAAAAAAAAP9/AAIAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAqlUAAwAAAACqZjMPwGs1nMVuN//JcTj/v2s1/75qNPy9aTX9vWo1/r5qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf+9ajX+vWk1/b5qNPy/azX/yXA4/8VuN//BazWdu2YzDwAAAACqVQADAAAAAAAAAAAAAAAAAAAAAAAAAACqVVUDAAAAALhqMSTCbDbTzHI5/71pNP29ajT8vmo1/r5qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX+vWo0/L1pNP3Mcjn/wmw207pnNyUAAAAAqlVVAwAAAAAAAAAAAAAAAP9/fwIAAAAAuGoxJMJrNePIcDj/vWo1+r5qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75rNv+/azf/v2s3/75rNv++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf+9ajX6yHA4/8JsNeO4ajEkAAAAAP9/fwIAAAAA//8AAf9/fwLEYjoNv2o11chwOP+8aTT7vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++azb/v2w3/71nMf+7Yyz/u2Ms/71nMf+/bDf/vms2/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vGk0+8hwOP+/azXVxHU6Df9/fwL//wABqlVVAwAAAAC8aDOezHI5/71pNfq+ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/79sN/+8ZjD/u2Iq/8N2Rf/MiV//zIlf/8N2Rf+7Yir/vGYw/79sN/++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/7xoNPvMcjn/vGgzngAAAACqVVUDAAAAALtqNzzGbjf/vmo1/L5qNf6+ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/v2w4/7tjLP/Fekv/5sez//ny7f///v7///7+//ny7f/mx7P/xXpL/7tjLP+/bDj/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX8xm43/75nMzsAAAAAAAAAALxpNbXKcTn/vWo0+75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf+/bDf/u2Qt/8mEWf/58ez/////////////////////////////////+fHs/8mEWf+7ZC3/v2w3/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf+9ajT7ynE5/71qNLQAAAAAvWo1K79qNfi/azX+vmo1/r5qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75rNv++aDP/wG87//br5P/////////+/+rOvf/UnHn/1Jx5/+rOvf////7///////br5P/Abjv/vmgz/75rNv++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX+v2s2/sBqNfi9ajUrvWo1fchwOP++ajT8vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/79sOP+6YCf/2qmL////////////3rSZ/7leJP+6YSn/umEp/7leJP/etJr////////////ZqYr/umAn/79sOP++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo0/MhwOP+9aDV8vmk0vcZuN/+9aTX9vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/79rN/+7Yyv/7NLC///+/v/16OD/vmk1/75qNP+/bTn/v205/75qNP++ajX/9enh///+/v/r0sL/u2Mr/79rN/++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vWk0/cZuN/+9aTS8vWk048JsNv+9aTX+vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNv+9aDL/8d7T///////qz77/u2Ms/79sOP++ajX/vmo1/79sOP+7Yyz/69C////////x3tP/vWgy/75qNv++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vWk1/sJsNv+9ajXivWk09r9rNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75rN/+8ZC7/7dbI///+/v/y4df/vGUv/79sOP+/bDj/v2w4/79sOP+8ZS//8uLX///+/v/t1sf/vGQu/75rN/++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/79rNf+9aTT2vWo1/r5qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/79sOP+5Xyf/3rSZ///////+/v3/1Z58/7daIP+7Yiv/u2Ir/7daIP/Vnn3//v79///////etJn/uV8n/79sOP++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf+9ajX+vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75rNv+9ZzD/xHlJ//z39P///////fn3/9yukv/Unnv/1J17/9yvkv/9+ff///////v39P/EeEj/vWcx/75rNv++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf+/bDj/umIq/9KZdP///v7//////////////////////////////////////9KZdf+6Yir/v2w4/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/v2s3/7piKv/PkGj/8uLY///+/v/+/fz//v38///+/v/y4tj/z5Bp/7piKv+/bDf/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/79sOP+8ZCz/u2Ut/9qpiv///////////9qoiv+7ZC3/vGQs/79sOP++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf/Abjr/umEp/86NZv///////////86NZv+6YSn/wG46/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNv+/azf/v2w3/79sN//Abjn/u2Qt/9GUb////////////9GUb/+7ZC3/wG45/79sN/+/bDf/v2s3/75qNv++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++azb/v2w4/75pNP+8ZS7/u2Ir/7piKv+8ZCz/tlke/82MZP///////////82MZP+2WR7/vGQs/7piKv+7Yiv/vGUu/75pNP+/bDj/vms2/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/79sN/+9ZzL/umAo/8BuOv/IglX/zo9o/9CTbP/QlG3/zY1k/92wlP///////////92wlP/NjWT/0JRt/9CTbP/Oj2j/yIJV/8BuOv+6YCj/vWcy/79sN/++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/v2w3/7tkLf/Cc0L/4Lif//bp4f/9+/r////////////////////////////+/v3//v79/////////////////////////////fv6//bp4f/guaD/wnNC/7tkLf+/bDf/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf+/bDf/vGUt/8iAU//26uP/////////////////////////////////////////////////////////////////////////////////////////////////9urj/8iAU/+8ZS3/v2w3/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75rNv++aTP/wG46//Xp4f///////////+/bzv/ZqYr/0ZZw/9CSbP/Qk2z/0JNs/9CTbP/Qk2z/0JNs/9CTbP/Qk2z/0JNs/9CSbP/RlnD/2amK/+/bzv////////////Xp4f/Abjr/vmkz/75rNv++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/79sOP+5YCf/2qqM////////////4bqh/7tiKf+6YCj/umIp/7piKv+6Yir/umIq/7piKv+6Yir/umIq/7piKv+6Yir/umIq/7piKv+6Yin/umAo/7tiKv/huqH////////////aq43/uWAn/79sOP++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/79rN/+8ZS7/79rM///+/v/159//vmkz/71pNP+/bTn/v2w4/79sN/+/bDf/v2w3/79sN/+/bDf/v2w3/79sN/+/bDf/v2w3/79sN/+/bDj/v205/71pM/++aTP/9eff///+/v/v2sz/vGUu/79rN/++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vms2/71oM//BcT//+O/p///////kwKv/umAo/79tOf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/79tOf+6YCj/5MCr///////47+n/wXE//71oM/++azb/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vms2/71oM//FeUr/+/bz///////dsJT/u2Iq/79tOf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/79tOf+7Yir/3bCV///////79vP/xXlK/71oM/++azb/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/v2w4/7heJf/Dd0f//Pj1///////crZD/tVcb/75qNv+/azf/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/v2s3/75qNv+1Vxv/3K2Q///////8+PX/w3dH/7heJf+/bDj/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++azb/u2Mr/9GWcf/w3ND//fv6//38+//47+n/37ac/8BuOv+8ZzD/v2s3/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf+/azf/vGcw/8BuOv/ftpv/+O/p//38+v/9+/r/8NzQ/9GXcf+7Yiv/vms2/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/79sN/+7Yir/3K+S//////////////////////////////////He0v/BcD3/vWgy/75rNv++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75rNv+9aDL/wXA9//He0v/////////////////////////////////cr5P/u2Iq/79sN/++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vWo1/r5qNf++ajX/vmo1/75qNf++ajX/v2w3/7tjLP/NjWT////////////68+7/5sSv/+TBq//w3dH////////////mxbH/u2Ep/79sN/++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/79sN/+7YSn/5sWw////////////8N3R/+TBq//mxLD/+vPv////////////zYxk/7tjLP+/bDf/vmo1/75qNf++ajX/vmo1/75qNf+9ajX+vWk09r9rNf++ajX/vmo1/75qNf++ajX/v2w4/7phKf/oy7n///////v39P/LiF7/uFwi/7phKP+8Zi//7NXH//7+/f/8+Pb/xXpK/7xmMP++azb/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vms2/7xmMP/Fekv//Pn2//7+/f/t1cb/vGUv/7phKP+4XCL/y4he//v39P//////6Mu5/7phKf+/bDj/vmo1/75qNf++ajX/vmo1/79rNf+9aTT2vWk048JsNv+9aTX+vmo1/75qNf++ajX/vmo0/75qNv/z49n//////+rOvP+5Xyb/wG47/8BvO/+6YSn/0JNs////////////0ZRu/7piKv+/bDj/vmo1/75qNf++ajX/vmo1/75qNf++ajX/v2w3/7tiKv/Qk2z////////////Qk23/umEp/8BvO//Abjv/uV8m/+nNu///////8+Xb/79rNv++aTT/vmo2/75qNf++ajX/vWk1/sJsNv+9ajXivmk0vcZuN/+9aTX9vmo1/75qNf++ajX/vmo0/75qNv/z49n//////+nNvP+5Xyb/wG47/8BvO/+6YSn/0JNs////////////0ZRu/7piKv+/bDj/vmo1/75qNf++ajX/vmo1/75qNf++ajX/v2w3/7tiKv/Qk2z////////////Qk2z/umEp/8BvO//Abjv/uV8n/+nNu///////9OXb/79rNv++aTT/vmo2/75qNf++ajX/vWk1/cZuN/+9aTS8vWo1fchwOP++ajT8vmo1/75qNf++ajX/v2w4/7phKf/oy7n////+//v28//LiF7/uFwi/7pgKP+8Zi//7NXG//7+/f/8+Pb/xXpL/7xmMP++azb/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vms2/7xmMP/Fekv//Pn2//7+/f/s1cb/vGUv/7pgKP+4XCL/y4he//v39P////7/6Mu5/7phKf+/bDj/vmo1/75qNf++ajX/vmo0/MhwOP+9aDV8v2g0LL9qNfm/azX+vmo1/r5qNf++ajX/v2w3/7tjLP/NjWT////////////68+//4Lmg/9qqjP/w3tL////////////mxbH/u2Ep/79sN/++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/79sN/+7YSn/5sax////////////8N3S/9qrjP/guaD/+vPv////////////zYxk/7tjLP+/bDf/vmo1/75qNf++ajX+v2o2/sBqNfi9ajUrAAAAAL5pNbXKcTj/vWo0+75qNf++ajX/vmo1/79sN/+6Yir/3K+T//////////////////////////////////He0//BcD3/vWgy/75rNv++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75rNv+9aDL/wXA9//He0//////////////////////////////////cr5P/u2Iq/79sN/++ajX/vmo1/75qNf+9ajT7ynA4/7xpNbUAAAAAAAAAAL9qNzzGbjf/vmo1/L5qNf6+ajX/vmo1/75qNf++azb/u2Mr/9GXcv/v2s3/+vTw//z49v/16eH/37ed/8BuOv+8ZzD/v2s3/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf+/azf/vGcw/8BtOv/ft53/9enh//z49v/69PD/79rN/9KXcv+7Yiv/vms2/75qNf++ajX/vmo1/75qNf++ajX8xm43/7tqNzwAAAAAqlVVAwAAAAC7aDOfzHI5/71pNfq+ajX/vmo1/75qNf++ajX/v2s3/7piKv+8ZzD/xHdH/8V7TP/Abjr/umAo/71oM/+/azf/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/v2s3/71pM/+6YCj/wG46/8V7TP/Ed0f/vGYw/7piKv+/azf/vmo1/75qNf++ajX/vmo1/7xoNPvMcjn/vWk0nwAAAACqVVUD//8AAf9/fwK2bTYOv2s11shwOP+8aTT7vmo1/75qNf++ajX/vmo1/79sOP++azb/vWcw/7xmL/++aTT/v2w4/75rNv++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75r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Nf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++azb/vms2/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vWk0/MJsNv/DbTb1uGk0OgAAAAD/f38CAAAAAAAAAAAAAAAAf38AAv8AAAG/ajUYwGo25sRuNv+9aTT8vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/v2s3/79sOP++azb/vWgz/71oM/++azb/v2w4/79rN/++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf+9aTT8xG42/79rNua3ZjMZ/wAAAX9/AAIAAAAAAAAAAapVVQMAAAAAvGk0tcpxOP+8aTT8vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/v2w4/7xlLv+6YCj/vWcx/8FxP//BcT//vWcx/7pgKP+8ZS7/v2w4/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/7xpNPzKcTj/u2kztgAAAACqVVUDAAAAAapVVQMAAAAAvWg1WslwOP+9aTT7vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++azb/vmo1/7phKf/IgVT/4Lmg//Hf1P/37eb/9+3m//Hf1P/guaD/yIFU/7phKf++ajX/vms2/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vWk0+8lwOP+/ajNZAAAAAKpVVQP/AAABxnE4Cb1pNN7Ebjf+vWk1/b5qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++azb/vmk0/7xmMP/etJn//fr4//////////////////////////////////35+P/es5j/vGYw/75pNP++azb/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/71pNf3Ebjf+vWk13d9/Pwj/AAABAAAAAL5oNV/KcTj/vWk0/L5qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vms2/7xlLv/mxrL////////+/v/+/fz///////////////////////79/P///v7//////+fHsv+8ZS7/vms2/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vWk0/MpxOP++aDNfAAAAAAAAAAC9ajXAyHA4/r5qNPy+ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/v2w4/7phKP/brI////////38+v///////v79/+nNu//aqoz/2qqM/+nNu//+/v3///////38+v//////2quO/7phKP+/bDj/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNPzIcDj+vWg1wAAAAAC5aDQsvmk1+L9rNv++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vms2/71nMf/Dd0b/+/Xy//79/P///v3/+fHs/82NZP+6YCj/umAn/7pgKP+6YCj/zY1k//nx7P///v3//v38//v18v/Edkb/vWcx/75rNv++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/wGs2/75qNfe8bTYqvmg1bsdvN/+9aTT9vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/79sOP+6YCf/2aeI///////+/fz///7+/9CVb/+4XSP/v206/79sOP+/bDj/v206/7hdI//QlXD////+//79/P//////2KeH/7pgJ/+/bDj/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/71pNP3Hbzf/vWk1bb1pNazHbzj/vmo0/L5qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf+/bDf/u2Iq/+jKtv////7///////Hf1P+8ZS//v2w4/75qNf++ajX/vmo1/75qNf+/bDf/vGUv//Hg1f////////7+/+fJtv+7Yir/v2w3/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajT8x284/71pNau+ajTRxG03/75pNf2+ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vms2/7xlLv/u2Mr////////////mxbD/umEp/79sOP++ajX/vmo1/75qNf++ajX/v2w4/7phKv/mxbD////////////u2Mr/vGUu/75rNv++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmk1/cRtN/++ajTQvWo168BrNv++ajX+vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/79rN/+8ZC3/7NTF////////////6Mu5/7piKv+/bDj/vmo1/75qNf++ajX/vmo1/79sOP+6Yir/6cy5////////////7NTF/7xkLf+/azf/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/71qNf7Aazb/vWo1675qNPe/ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf+/bDj/umEo/+O+p////v7///7+//jv6f/Abzv/vmgz/79sOP+/azf/v2s3/79sOP++aDP/wG88//jv6f///v7////+/+O+p/+6YSj/v2w4/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/v2o1/71pNfi+ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/v2w4/7piKv/QlG7///////78+///////4ryk/7ldJP+8ZjD/u2Qt/7tkLf+8ZjD/uV4k/+O9pf///////vz7///////QlG3/umIq/79sOP++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vWgz//Lh1v///////vz7///////lw67/xHlJ/8yJX//MiV//xXlJ/+XEr////////vz7///////x4NX/vWgz/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/v2s3/7xkLf/Lh1z//fv6///////+/Pv///////36+P////////////36+P///////vz7///////9+/r/yodc/7tkLf+/azf/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf+/bDj/umIq/9CVcP/8+Pb///////79/f///////////////////////v39///////8+Pb/0ZZx/7piKv+/bDj/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/79sOP+6Yir/yYJW/+vSwv/+/fz////////+/v///v7///////79/P/r0cH/yIJV/7tiKv+/bDj/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/v2w4/7xlLv+8ZS7/yIBS//Hg1P////////////Hg1P/IgFL/vGUu/7tlLv+/bDj/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf+/azf/wG05/7hdI//pzLn////////////pzLn/uF0j/8BtOf+/azf/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/79sN/+8ZC3/6tC+////////////6tC+/7xkLf+/bDf/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf+/bDf/u2Mr/+rPvf///////////+rPvf+7Yyv/v2w3/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++azb/v2w4/79sOP+/bDf/v2w3/79sN/+/bDf/wG45/7xlLf/q0L7////////////q0L7/vGUt/8BuOf+/bDf/v2w3/79sN/+/bDf/v2w4/79sOP++azb/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/79rN/+/bDf/vGYw/7phKP+6YCj/umIq/7tjK/+7Yyv/u2Mr/7xlLf+4WyD/6c26////////////6c26/7hbIP+8ZS3/u2Mr/7tjK/+7Yyv/umIq/7pgKP+6YSj/vGYw/79sN/+/azf/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/79sOP+8Zi//u2Mr/8V7TP/Vnnv/4Lie/+fItf/qzr3/6s++/+rPvv/qz7//6c26//jv6v////////////jv6v/pzbr/6s+//+rPvv/qz77/6s69/+fItf/guJ7/1Z57/8V7TP+7Yiv/vGYv/79sOP++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/79sOP+6Yir/x31P/+fHs//79/T//////////////////////////////////////////////////v38//79/P/////////////////////////////////////////////////79/T/58i0/8d9T/+6Yir/v2w4/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/79sOP+7Yir/0ZRu//v18f/////////+//79/f/////////////////////////////////////////////////////////////////////////////////////////////////+/f3////+///////79fH/0ZRu/7tiKv+/bDj/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/79sN/+7ZCz/y4lf//37+f///////vz7////////////9Obd/+3WyP/qz77/6s++/+rPvv/qz77/6s++/+rPvv/qz77/6s++/+rPvv/qz77/6s++/+rPvv/qz77/6s++/+3WyP/05t3////////////+/Pv///////37+f/LiV//u2Qs/79sN/++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNv++ajT/vmo0//Pj2v///////vz6///////nybb/yYRY/79rN/+7Yyz/u2Mr/7tjK/+7Yyv/u2Mr/7tjK/+7Yyv/u2Mr/7tjK/+7Yyv/u2Mr/7tjK/+7Yyv/u2Mr/7tjK/+7Yyz/v2s3/8mEWP/nybb///////78+v//////8+Pa/75qNf++ajT/vmo2/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf+/bDj/umIp/9OZdv///////fz7///////hvKP/uV4l/7xlLv++ajX/v2s3/79sN/+/bDf/v2w3/79sN/+/bDf/v2w3/79sN/+/bDf/v2w3/79sN/+/bDf/v2w3/79sN/+/bDf/v2s3/75qNf+8ZS7/uV4l/+G6ov///////fz7///////Tmnb/umIp/79sOP++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/v2w4/7phKv/oyrf///7+///+/v/36+T/v2w4/71pNP+/bDj/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/v2w4/71pNP+/bDj/9+vk/////v///v7/6Mq3/7phKv+/bDj/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo2/75pNP++bDf/9Obd////////////4r2m/7pgJ/+/bDj/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf+/bDj/umAn/+K9pv////////////Tm3f++bDf/vmk0/75qNv++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75rNv+9ZzH/wnRD//v18v///////////9ajgf+6YSn/v2w4/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/v2w4/7phKf/Wo4H////////////79fL/wnRD/71nMf++azb/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++azb/vWcx/8Z9T//9+vj////////////TmXT/u2Ms/79sN/++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/79sN/+7Yyz/05l1/////////////fr4/8Z9T/+9ZzH/vms2/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/v205/7piKv/CdUT//fr5////////////zo5l/7dcIv/Abjr/vmo2/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNv/Abjr/t1wi/86OZf////////////36+f/CdUT/umIq/79tOf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/v2s3/7phKf/DdkX/3rSa//79/f///v7//////+bGsf/Hf1H/u2Iq/75qNf++azb/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75rNv++ajX/u2Iq/8d+Uf/mxrL////////+/v/+/f3/3rSZ/8N2Rf+6YSr/v2s3/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vms2/7tjK//XpIP/+fLu///////+/f3//v79//79/f///////fv5/+C3nv+9ZzH/vmk0/75rNv++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75rNv++aTT/vWcx/+C3nf/9+vn///////79/f/+/v3//v39///////68+7/16SD/7tjK/++azb/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/v2w3/7phKf/brpD////////////+/Pz///////////////////7+//7+/f//////58i0/7xlLv+/azb/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf+/azb/vGUu/+bItP///////v7+///+/v/////////////////+/Pz////////////crpH/umEp/79sN/++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/v2w3/7tjLP/Mi2L////+//79/P///v7///////Hf0//y4tj/8NzQ//78+////////fz6///////XpYX/umEo/79sOP++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf+/bDj/umEo/9imhf///////fz6///////+/Pr/8NzQ//Li2P/x39T////////+/v/+/fz//////8yKYf+7Yyz/v2w3/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNPe/ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/79sN/+7Yyz/69HB///////+/fz//fv5/9Sdev+7Yyv/vmk1/7tjLP/MiV//+PDr//7+/f///v3/9uvj/79tOf++aTT/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmk0/79tOv/26+T///7+//7+/f/48Or/y4lf/7tjLP++aTX/u2Mr/9Wee//9+/n//v38///////r0cH/u2Mr/79rN/++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/v2o1/71pNfi9ajXrwGs2/75qNf6+ajX/vmo1/75qNf++ajX/vmo1/75rNv+9ZzH/w3ZF//v18v////7//////+G6ov+4XCH/v2w4/75qNf+/bTn/uFwi/9Sdev///////v38///////NjWT/u2Mr/79rN/++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/v2s3/7tjLP/NjGP///////79/f//////1Z16/7hcIv+/bTn/vmo1/79sOP+4WyH/4bqi//////////7/+/Xy/8N2Rv+9ZzH/vms2/75qNf++ajX/vmo1/75qNf++ajX/vWo1/sBrNv+9ajXrvmo00cRtN/++aTX9vmo1/75qNf++ajX/vmo1/75qNf+/azf/u2Qt/8uHXP/+/v3////+///////MimD/u2Qt/79sN/++ajX/vms2/71pM//CdEL/+/Xy////////////16OC/7phKP+/bDj/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/79sOP+6YSn/1qF+////////////+/bz/8N0Q/+9aTP/vms2/75qNf+/bDf/u2Qt/8yKYP////////7+///////LiV//u2Qt/79rN/++ajX/vmo1/75qNf++ajX/vmo1/75pNf3EbTf/vmo00L1pNazHbzj/vmo0/L5qNf++ajX/vmo1/75qNf++ajX/v2s3/7tkLf/Lh1z///7+///+/v//////zIpg/7tkLf+/bDf/vmo1/75rNv+9aTP/wnRC//v18v///////////9ejgv+6YSj/v2w4/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf+/bDj/umEp/9ahf/////////////v28//CdEP/vWkz/75rNv++ajX/v2w3/7tkLf/MimD////////+/v//////y4lf/7tkLf+/azf/vmo1/75qNf++ajX/vmo1/75qNf++ajT8x284/71pNau+aDVux283/71pNP2+ajX/vmo1/75qNf++ajX/vmo1/75rNv+9ZzH/w3ZF//v18v///////////+C6of+4XCH/v2w4/79sOP/Abjr/uFwi/9Sdev///////v38///////NjWT/u2Mr/79rN/++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/v2s3/7tjLP/NjGP///////79/f//////1Jx5/7hcIv/AbTr/v2w4/79sOP+4WyH/4Lqi//////////7/+/Xy/8N3Rv+9ZzH/vms2/75qNf++ajX/vmo1/75qNf++ajX/vWk0/cdvN/+9aTVtuWg0LL5pNfi/azb/vmo1/75qNf++ajX/vmo1/75qNf++ajX/v2w3/7tjLP/r0cH///////79/P/9+/n/1J16/7piKv+7Yir/umEp/8uJX//48Or//v79///+/f/26+P/v205/75pNP++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++aTT/v205//br5P///v3//v79//nw6v/LiF//umEp/7tiKv+6Yir/1J56//37+f/+/fz//////+vRwf+7Yyv/v2s3/75qNf++ajX/vmo1/75qNf++ajX/vmo1/8BrNv++aTX4t2o1KwAAAAC8aTTByHA4/r5qNPy+ajX/vmo1/75qNf++ajX/vmo1/79sN/+7Yyz/zIti///////+/fz///7+///////u2cz/476n/+vRwP/+/Pv///////38+v//////16WF/7phKP+/bDj/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/v2w4/7phKP/Ypob///////38+v///////vz7/+vRwP/jvqf/7tnM/////////v7//v38///////Mi2H/u2Ms/79sN/++ajX/vmo1/75qNf++ajX/vmo1/75qNPzIcDj+vWo1wAAAAAAAAAAAvms1X8txOP+9aTT8vmo1/75qNf++ajX/vmo1/75qNf++ajX/v2w3/7phKf/crpH////////////+/Pv//////////////////v39//7+/v//////58i1/7xlLv+/azb/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf+/azb/vGUu/+fItf////////7+//79/f/////////////////+/Pv////////////crpL/umEp/79sN/++ajX/vmo1/75qNf++ajX/vmo1/75qNf+9aTT8ynE4/75rNV8AAAAA/wAAAcZxOAm9aTTexG03/r1pNf2+ajX/vmo1/75qNf++ajX/vmo1/75qNf++azb/u2Mr/9ikhP/58u3////////////////////////////9+vn/4Lif/71nMf++aTT/vms2/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vms2/75pNP+9ZzH/4Lie//36+f////////////////////////////ry7v/XpIT/u2Ir/75rNv++ajX/vmo1/75qNf++ajX/vmo1/75qNf++aTX9xG43/r5qNd3GVTgJ/wAAAapVVQMAAAAAu2o1W8lwOP+9aTT7vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/79rN/+6YSn/xHhI/9usjv/qz7//8NvP/+3Uxf/ftZr/yYJV/7tiKv++ajX/vms2/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++azb/vmo1/7phKf/IglX/37Wa/+3Uxf/w28//6tC//9usjv/EeEj/umEp/79rN/++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vWk0+8lwOP+9aDVaAAAAAKpVVQMAAAABqlVVAwAAAAC9aTO2ynE4/7xpNPy+ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/v2w4/71nMf+6YCj/u2Ir/7xkLv+7Yyv/umAo/7xlLv+/bDj/vmo2/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNv+/bDj/vGUu/7pgKP+7Yyv/vGQu/7tiK/+6YCj/vWcw/79sOP++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vGk0/MpxOP+8aDS3AAAAAKpVVQMAAAABAAAAAH9/AAL/AAABv2o1GMBrNubEbjb/vWk0/L5qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++azb/v2w4/79sN/++azf/v2w3/79sOP+/azf/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/79rN/+/bDj/v2w3/75rN/+/bDf/v2w4/75rNv++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vWk0/MRuNv/AazbmwXAzGf8AAAF/fwACAAAAAAAAAAAAAAAA/39/AgAAAAC+ZzM7w2029cJsNv+9aTT8vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vWk0/MJsNv/CbDX2uWczOwAAAAD/f38CAAAAAAAAAAAAAAAAAAAAAAAAAAD/VVUDAAAAALloNEnDbTb0xG43/7xpNPu+ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vGk0+8RtN//EbTb0uWg0SQAAAAD/VVUDAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAL9/PwQAAAAAvGgyPcNsNePJcTj/vWo0/L1pNf2+ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf+9aTX9vWo0/MlxOP/CbDbkvGgyPQAAAAC/fz8EAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA/1VVAwAAAACvYCsdwGo1tMlwOP/Ebjf/vWo0/L5qNPy+ajX+vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/r5qNPy9ajT7xG43/8lwOP/CazW0smYzHgAAAAC/Pz8EAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAACqVQADAAAAAAAAAADBajVbwmw22MpxOP/Ibzj/v2s1/71pNP2+ajT8vmk1/b1qNf6+ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vWo1/r5pNf2+ajT8vWk0/b9rNf/Ibzj/y3E5/8FsNtm9aTZeAAAAAAAAAACqVQADAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAP//AAH//wABAAAAAJlmMwq9ajRiwWs2vMBrNfbHbzf/x284/8RtN//Aazb/v2s1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/v2s1/8BrNv/EbTf/x284/8dvOP/Bazb1wWs2wL5pM2O5XC4LAAAAAP8AAAF/fwACAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAKpVVQMAAAAAAAAAAAAAAAC9bDYvwWw2bL5pNau+ajXQvWo1671pNPi+ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/75qNf++ajX/vmo1/71pNPi9ajXrvmo00L5pNavBbDZswmk3LgAAAAAAAAAAAAAAAKpVVQMAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=','base64'));
SITE_ICONS.set('/family-tree-mask-v2.svg',Buffer.from('PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCAxNiAxNiI+PGcgZmlsbD0ibm9uZSIgc3Ryb2tlPSIjMDAwIiBzdHJva2Utd2lkdGg9IjAuOTUiIHN0cm9rZS1saW5lY2FwPSJyb3VuZCIgc3Ryb2tlLWxpbmVqb2luPSJyb3VuZCI+PHBhdGggZD0iTTQuNCA1LjJ2LjhxMCAyIDIgMmgzLjJxMiAwIDItMnYtLjhNOCA4djIuNCIvPjxjaXJjbGUgY3g9IjQuNCIgY3k9IjQiIHI9IjEuMzUiLz48Y2lyY2xlIGN4PSIxMS42IiBjeT0iNCIgcj0iMS4zNSIvPjxjaXJjbGUgY3g9IjgiIGN5PSIxMS44IiByPSIxLjU1Ii8+PC9nPjwvc3ZnPg==','base64'));
const VERSIONED_ICONS=new Set(['/family-tree-v2-64.png','/family-tree-touch-v2-180.png','/family-tree-v2.ico','/family-tree-mask-v2.svg']);
const iconType=path=>path.endsWith('.ico')?'image/x-icon':path.endsWith('.svg')?'image/svg+xml':'image/png';
const SID='__Secure-family_session',CSRF='__Secure-family_login',CHANGE_CSRF='__Secure-family_change';
const TOKEN=/^[A-Za-z0-9_-]{43}$/;
const SESSION_MS=12*60*60*1000,MAX_SESSIONS=64,FORM_MS=600_000,MAX_FORM_CHALLENGES=512;
const headers={
 'Cache-Control':'private, no-store, max-age=0',
 'X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer',
 'X-Robots-Tag':'noindex, nofollow, noarchive','Cross-Origin-Resource-Policy':'same-origin',
 'X-Frame-Options':'DENY','Permissions-Policy':'geolocation=(),microphone=(),camera=()'
};
const PAGE_POLICY="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; img-src 'self' blob: data:; base-uri 'none'; object-src 'none'; frame-ancestors 'none'; form-action 'self'";
const LOGIN_POLICY="default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; base-uri 'none'; object-src 'none'; frame-ancestors 'none'; form-action 'self'";
const token=()=>randomBytes(32).toString('base64url');
const digest=s=>createHash('sha256').update(s,'utf8').digest();
const matches=(a,b)=>typeof a==='string' && typeof b==='string' && TOKEN.test(a)&&TOKEN.test(b)&&timingSafeEqual(Buffer.from(a,'ascii'),Buffer.from(b,'ascii'));
const keyFor=s=>digest(s).toString('hex');
// Fixed KDF parameters (bounded ~32 MiB RAM; three passes). No parameters
// supplied by a request or untrusted configuration are accepted.
const deriveAsync=promisify(scrypt),KDF=Object.freeze({N:32768,r:8,p:3,maxmem:48*1024*1024});
const KDF_PREFIX='scrypt-v1$32768$8$3$';
const CURRENT_FILE='/data/access.sha256';
function validInput(value){
 return typeof value==='string' && Buffer.byteLength(value,'utf8')<=512 &&
    value.length<=256 && !/[\u0000-\u001f\u007f]/.test(value) && value.isWellFormed();
}
// The identical, dependency-free validator runs locally and on the server.
// Count Unicode code points, not UTF-16 units. Never echo password contents.
function codeProblem(value){
 if(typeof value!=='string'||value==='')return 'Поле «Новый код» пустое. Введите код вручную.';
 if(/[\u0000-\u001f\u007f]/.test(value))return 'В новом коде есть табуляция или другой управляющий символ. Введите код вручную.';
 if(/[\ud800-\udfff]/u.test(value))return 'В новом коде есть повреждённый символ. Введите код вручную.';
 if(!value.trim())return 'Новый код не может состоять только из пробелов.';
 const n=Array.from(value).length;
 if(n<8||n>128)return 'Нужно от 8 до 128 символов. Получено: '+n+'.';
 return '';
}
// Only a count and a confirmation indicator are rendered, never the input.
function checkChangeForm(){
 const field=document.getElementById('newCode'),again=document.getElementById('confirmCode');
 const lengthHint=document.getElementById('codeLength'),matchHint=document.getElementById('codeMatch');
 const form=field.form;
 function hint(el,text,state){
   if(el.textContent!==text)el.textContent=text;
   if(el.dataset.state!==state)el.dataset.state=state;
 }
 function update(strict){
   const next=field.value,repeat=again.value,n=Array.from(next).length;
   const error=codeProblem(next);
   const different=repeat!==next;
   const showError=!!(strict||n);
   hint(lengthHint,!showError?'Не менее 8 символов':error||('Длина подходит: '+n),!showError?'idle':error?'bad':'good');
   hint(matchHint,(!repeat&&!strict)?'':different?'Коды не совпадают':next?'Коды совпадают':'',(!repeat&&!strict)?'idle':different?'bad':'good');
   field.setAttribute('aria-invalid',String(!!(showError&&error)));
   again.setAttribute('aria-invalid',String(!!((repeat||strict)&&different)));
   return error?field:different?again:null;
 }
 for(const type of ['input','change','focusin','focusout'])form.addEventListener(type,()=>update(false));
 window.addEventListener('pageshow',()=>update(false));
 form.addEventListener('invalid',()=>update(true),true);
 form.addEventListener('submit',event=>{
   const bad=update(true);
   if(bad){event.preventDefault();bad.focus();}
 });
 update(false);
}
function fixedToken(s,n){
 if(typeof s!=='string'||!(/^[A-Za-z0-9_-]+$/).test(s))throw Error('credential_unavailable');
 const b=Buffer.from(s,'base64url');
 if(b.length!==n||b.toString('base64url')!==s)throw Error('credential_unavailable');
 return b;
}
export function loadCredential(path){
 const fd=openSync(path,fsConstants.O_RDONLY|fsConstants.O_NOFOLLOW);
 try{
   const st=fstatSync(fd);
   if(!st.isFile()||st.size>256)throw Error('credential_unavailable');
   const raw=readFileSync(fd,'utf8'),encoded=raw.endsWith('\n')?raw.slice(0,-1):raw;
   if(/^[0-9a-fA-F]{64}$/.test(encoded))return {raw,kind:'legacy',hash:Buffer.from(encoded,'hex')};
   if(!encoded.startsWith(KDF_PREFIX))throw Error('credential_unavailable');
   const parts=encoded.slice(KDF_PREFIX.length).split('$');
   if(parts.length!==2)throw Error('credential_unavailable');
   return {raw,kind:'scrypt',salt:fixedToken(parts[0],16),hash:fixedToken(parts[1],32)};
 }finally{closeSync(fd);}
}
async function verifyCode(record,value){
 if(!validInput(value))return false;
 if(record.kind==='legacy'){
   const same=timingSafeEqual(digest(value),record.hash);
   return TOKEN.test(value)&&same;
 }
 const actual=await deriveAsync(Buffer.from(value,'utf8'),record.salt,32,KDF);
 return timingSafeEqual(actual,record.hash);
}
async function encodeCode(value){
 const salt=randomBytes(16),hash=await deriveAsync(Buffer.from(value,'utf8'),salt,32,KDF);
 return KDF_PREFIX+salt.toString('base64url')+'$'+hash.toString('base64url')+'\n';
}
// Atomically replace the current record only if it is still the one verified.
// A process-local KDF lock prevents concurrent expensive requests; an exclusive
// short-lived lock file protects the compare/rename even between processes.
function replaceCredential(path,expected,encoded){
 const dir=dirname(path),lock=path+'.change.lock',temporary=join(dir,'.'+basename(path)+'.'+token()+'.tmp');
 let lockFd=null,tempFd=null,dirFd=null,created=false,renamed=false,durable=false;
 try{
   lockFd=openSync(lock,fsConstants.O_WRONLY|fsConstants.O_CREAT|fsConstants.O_EXCL,0o600);
   if(loadCredential(path).raw!==expected)throw Error('credential_changed');
   dirFd=openSync(dir,fsConstants.O_RDONLY|fsConstants.O_DIRECTORY);
   // Check directory fsync support before any visible change.
   fsyncSync(dirFd);
   tempFd=openSync(temporary,fsConstants.O_WRONLY|fsConstants.O_CREAT|fsConstants.O_EXCL,0o600);created=true;
   fchmodSync(tempFd,0o600);writeFileSync(tempFd,encoded,'utf8');fsyncSync(tempFd);closeSync(tempFd);tempFd=null;
   renameSync(temporary,path);renamed=true;
   try{fsyncSync(dirFd);durable=true;}catch{}
   return durable;
 }catch(e){
   // Never revert to the old record if rename already succeeded.
   if(renamed)return false;
   throw e;
 }finally{
   if(tempFd!==null)try{closeSync(tempFd);}catch{}
   if(created&&!renamed)try{unlinkSync(temporary);}catch{}
   if(dirFd!==null)try{closeSync(dirFd);}catch{}
   if(lockFd!==null){try{closeSync(lockFd);}catch{}try{unlinkSync(lock);}catch{}}
 }
}

function cookie(name,value,seconds){
 return name+'='+value+'; Path='+BASE+'; Max-Age='+seconds+'; Secure; HttpOnly; SameSite=Strict';
}
function getCookie(req,name){
 const raw=req.headers.cookie;
 if(typeof raw!=='string'||raw.length>8192)return null;
 const matches=raw.split(';').map(s=>s.trim()).filter(s=>s.startsWith(name+'='));
 if(matches.length!==1)return null;
 const value=matches[0].slice(name.length+1);
 return TOKEN.test(value)?value:null;
}
const trustedOrigin=req=>req.headers.origin===ORIGIN&&
   (req.headers['sec-fetch-site']===undefined||req.headers['sec-fetch-site']==='same-origin');
const jsonError=(res,status,error)=>send(res,status,JSON.stringify({error}),{'Content-Type':'application/json; charset=utf-8','Content-Security-Policy':"default-src 'none'; sandbox; frame-ancestors 'none'"});
function send(res,status,body='',extra={}){
 res.writeHead(status,{...headers,...extra});
 res.end(body);
}
const redirect=(res,target,cookies=[])=>send(res,303,'',{'Location':target,...(cookies.length?{'Set-Cookie':cookies}:{})});
function formPage({kind,challenge,scriptNonce,message='',notice=''}) {
 const login=kind==='login',change=kind==='change-code';
 const title=login?'Семейное древо':change?'Сменить код доступа':'Выйти из анкеты?';
 const field=(name,label,autocomplete,min='')=>'<label for="'+name+'">'+label+'</label><div class="input-row"><input id="'+name+'" type="password" name="'+name+'" autocomplete="'+autocomplete+'" autocapitalize="none" spellcheck="false" required maxlength="256"'+min+'><button type="button" class="toggle" data-for="'+name+'" aria-controls="'+name+'" aria-pressed="false">Показать</button></div>';
 const inputs=login?field('password','Код доступа','current-password'):change?
   field('current','Текущий код','current-password')+field('newCode','Новый код','new-password',' minlength="8" aria-describedby="codeLength"')+
   '<div class="hint" id="codeLength" role="status">Не менее 8 символов</div>'+
   field('confirmCode','Повторите новый код','new-password',' minlength="8" aria-describedby="codeMatch"')+
   '<div class="hint" id="codeMatch" role="status"></div>':'';
 return '<!doctype html><html lang="ru"><meta charset="utf-8"><link rel="icon" type="image/x-icon" sizes="16x16 32x32 48x48 64x64" href="/family/family-tree-v2.ico"><link rel="icon" type="image/png" sizes="64x64" href="/family/family-tree-v2-64.png"><link rel="apple-touch-icon" sizes="180x180" href="/family/family-tree-touch-v2-180.png"><link rel="mask-icon" href="/family/family-tree-mask-v2.svg" color="#3468bb"><meta name="referrer" content="same-origin"><meta name="viewport" content="width=device-width,initial-scale=1"><title>'+title+'</title><style>'+
 'body{margin:0;padding:24px;min-height:80vh;display:grid;grid-template-columns:minmax(0,1fr);place-items:center;font:17px/1.5 system-ui,sans-serif;background:#eef4ff;color:#122746}main{background:white;padding:26px;border:1px solid #d5e0f1;border-radius:20px;width:min(100%,460px);min-width:0;box-sizing:border-box;box-shadow:0 16px 44px #142e5010}h1{font-size:24px;margin:0 0 12px}p{margin:0 0 18px}label{display:block;font-weight:600;margin:12px 0 6px}input{box-sizing:border-box;width:100%;padding:13px;font:inherit;border-radius:8px;border:1px solid #90a4be;min-width:0}.input-row{display:flex;gap:6px;align-items:stretch}button,a{box-sizing:border-box;display:block;width:100%;padding:12px 14px;font:600 16px system-ui;text-align:center;border-radius:8px;text-decoration:none;margin-top:16px}button{background:#215dcc;color:#fff;border:none;cursor:pointer}.toggle{width:auto;flex:none;margin:0;background:#eef4ff;color:#174992;padding:0 10px;font-size:13px}a{color:#215dcc}.warn{color:#a32832}.notice{background:#edf5ff;color:#164f92;padding:11px;border-radius:8px}.small{font-size:14px;color:#415775}@media(max-width:480px){body{padding:12px;min-height:80vh}main{padding:18px;border-radius:14px}h1{font-size:22px}p{margin-bottom:12px}label{margin-top:9px}input{padding:11px 9px}.toggle{padding:0 7px}button,a{margin-top:12px}.toggle{margin:0}}@media(prefers-color-scheme:dark){body{background:#0e192a;color:#e4ecf7}main{background:#142237;border-color:#394e69}input{background:#0d1929;color:#f0f5fc;border-color:#60758c}.toggle{background:#253752;color:#b6d1ff}a{color:#9bc1ff}.warn{color:#ff9ca7}.notice{background:#253752;color:#c4d9ff}.small{color:#a8bbd5}}.hint{font-size:14px;margin-top:4px;min-height:1.5em;color:#415775}.hint[data-state=good]{color:#124f97}.hint[data-state=bad]{color:#a32832}input[aria-invalid=true]{border-color:currentColor}@media(prefers-color-scheme:dark){.hint{color:#a8bbd5}.hint[data-state=good]{color:#91ccff}.hint[data-state=bad]{color:#ff9ca7}}</style><main><h1>'+title+'</h1>'+
 (message?'<p class="warn" role="alert">'+message+'</p>':'')+(notice?'<p class="notice" role="status">'+notice+'</p>':'')+
 '<p>'+(login?'Закрытое семейное пространство. Введите код доступа.':change?'Введите текущий код один раз, придумайте новый и повторите его. После смены всем участникам потребуется войти с новым кодом.':'На этом устройстве потребуется снова ввести код доступа.')+'</p>'+
 '<form method="post" action="./'+kind+'"><input type="hidden" name="csrf" value="'+challenge+'">'+inputs+
 (change?'<p class="small">От 8 до 128 символов. Кириллица разрешена. Регистр и пробелы учитываются.</p>':'')+
 '<button type="submit">'+(login?'Войти':change?'Сменить код':'Выйти')+'</button></form>'+
 (login?'<a href="./change-code">Сменить код доступа</a>':change?'<a href="./">Отмена</a>':'<a href="./">Остаться</a>')+'</main>'+
 '<script nonce="'+scriptNonce+'">for(const b of document.querySelectorAll("[data-for]"))b.addEventListener("click",()=>{const f=document.getElementById(b.dataset.for);const show=f.type==="password";f.type=show?"text":"password";b.textContent=show?"Скрыть":"Показать";b.setAttribute("aria-pressed",String(show));});'+
 (change?codeProblem.toString()+';('+checkChangeForm.toString()+')();':'')+'</script></html>';
}
// HTML form navigation with no-referrer can send Origin:null. Do not relax
// trustedOrigin; preserve the canonical origin on these auth documents only.
function formHeaders(scriptNonce){
 return {'Content-Type':'text/html; charset=utf-8','Referrer-Policy':'same-origin',
  'Content-Security-Policy':LOGIN_POLICY+(scriptNonce?"; script-src 'nonce-"+scriptNonce+"'":"")};
}
function recoveryPage(res,kind,status=403,message='Не удалось безопасно отправить форму. Откройте её заново в обычной вкладке браузера и повторите.'){
 // Static safe link and message; never issue/rotate CSRF cookies because of
 // foreign or null-Origin POST, and never reflect submitted form data.
 const target=kind==='change-code'?'./change-code':kind==='logout'?'./logout':'./login';
 return send(res,status,'<!doctype html><html lang="ru"><meta charset="utf-8"><link rel="icon" type="image/x-icon" sizes="16x16 32x32 48x48 64x64" href="/family/family-tree-v2.ico"><link rel="icon" type="image/png" sizes="64x64" href="/family/family-tree-v2-64.png"><link rel="apple-touch-icon" sizes="180x180" href="/family/family-tree-touch-v2-180.png"><link rel="mask-icon" href="/family/family-tree-mask-v2.svg" color="#3468bb"><meta name="referrer" content="same-origin"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Откройте форму заново</title><style>body{font:17px/1.6 system-ui,sans-serif;padding:24px;background:#eef4ff;color:#122746}main{max-width:460px;margin:7vh auto;background:white;padding:22px;border:1px solid #d5e0f1;border-radius:14px}a{display:block;color:#215dcc;font-weight:600;padding:12px 0}@media(prefers-color-scheme:dark){body{background:#0e192a;color:#e4ecf7}main{background:#142237;border-color:#394e69}a{color:#9bc1ff}}</style><main><h1>Откройте форму заново</h1><p role="alert">'+message+'</p><a href="'+target+'" target="_top">Открыть форму</a><a href="./" target="_top">На главную</a></main></html>',formHeaders());
}
function challengeCookie(kind,value){return (kind==='login'?CSRF:CHANGE_CSRF)+'_'+value.slice(0,22);}
function formResponse(res,kind,challenge,status=200,message='',notice=''){
 // Keep CSRF and CSP nonce separate; the same valid CSRF cookie may be
 // reused across tabs, but each document receives a fresh CSP nonce.
 const scriptNonce=token();
 return send(res,status,formPage({kind,challenge,scriptNonce,message,notice}),{
  ...formHeaders(scriptNonce),'Set-Cookie':cookie(challengeCookie(kind,challenge),challenge,FORM_MS/1000),
  ...(status===429?{'Retry-After':'60'}:{})});
}
function logoutPage(res,user,status=200,message=''){
 const scriptNonce=token();
 return send(res,status,formPage({kind:'logout',challenge:user.csrf,scriptNonce,message}),formHeaders(scriptNonce));
}
async function readLimited(input,limit) {
 let total=0;const chunks=[];
 for await(const part of input){
   const chunk=Buffer.isBuffer(part)?part:Buffer.from(part);total+=chunk.length;
   if(total>limit)throw Error('too_large');
   chunks.push(chunk);
 }
 return new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks,total));
}
function formContent(req){return typeof req.headers['content-type']==='string'&&req.headers['content-type'].split(';')[0].trim().toLowerCase()==='application/x-www-form-urlencoded';}
function formFields(body,expected){
 const p=new URLSearchParams(body);
 if([...p.keys()].length!==expected.length||expected.some(k=>p.getAll(k).length!==1))return null;
 return Object.fromEntries(p);
}
async function streamResponse(res,response){
 const out={...headers,...Object.fromEntries(response.headers)};
 res.writeHead(response.status,out);
 if(!response.body){res.end();return;}
 await pipeline(Readable.fromWeb(response.body),res);
}
export function familyServer({db,page,profiles,credentialPath=CURRENT_FILE,clock=()=>Date.now()}){
 if(!db||typeof page!=='string'||typeof profiles!=='string'||typeof credentialPath!=='string')throw Error('configuration_unavailable');
 let credential=loadCredential(credentialPath),credentialBusy=false,activeApiWrites=0,activeFileWrites=0;
 const sessions=new Map(),failures=[],formChallenges=new Map();
 function pruneFormChallenges(){
   const now=clock();
   for(const [value,record] of formChallenges)if(record.expire<=now)formChallenges.delete(value);
 }
 function validFormChallenge(req,kind,value){
   if(typeof value!=='string'||!TOKEN.test(value))return false;
   const record=formChallenges.get(value);
   return !!record&&record.kind===kind&&record.expire>clock()&&matches(value,getCookie(req,challengeCookie(kind,value)));
 }
 function issueFormChallenge(req,kind){
   pruneFormChallenges();
   const raw=req.headers.cookie;
   // Reuse a valid cookie if present. Distinct cookie names also handle two
   // first GETs arriving in parallel before any cookie could have been set.
   if(typeof raw==='string'&&raw.length<=8192)for(const entry of raw.split(';')){
     const parts=entry.trim().split('=');
     if(parts.length!==2)continue;
     const [name,value]=parts;
     if(TOKEN.test(value)&&name===challengeCookie(kind,value)&&validFormChallenge(req,kind,value)){
       formChallenges.delete(value);
       formChallenges.set(value,{kind,expire:clock()+FORM_MS});
       return value;
     }
   }
   const value=token();
   while(formChallenges.size>=MAX_FORM_CHALLENGES)formChallenges.delete(formChallenges.keys().next().value);
   formChallenges.set(value,{kind,expire:clock()+FORM_MS});
   return value;
 }
 function respondForm(req,res,kind,status=200,message='',notice=''){
   return formResponse(res,kind,issueFormChallenge(req,kind),status,message,notice);
 }
 function refreshCredential(){
   try{
     const fresh=loadCredential(credentialPath);
     if(fresh.raw!==credential.raw){credential=fresh;sessions.clear();formChallenges.clear();}
   }catch{sessions.clear();formChallenges.clear();throw Error('credential_unavailable');}
   return credential;
 }
 function clean(){
   const now=clock();for(const [key,s] of sessions)if(s.expire<=now)sessions.delete(key);
   while(failures.length&&failures[0]<=now-60_000)failures.shift();
 }
 function session(req){
   clean();const value=getCookie(req,SID);if(!value)return null;
   const key=keyFor(value),s=sessions.get(key);return s?{key,...s}:null;
 }
 function loginSuccess(req,res){
   const old=session(req);if(old)sessions.delete(old.key);
   while(sessions.size>=MAX_SESSIONS)sessions.delete(sessions.keys().next().value);
   const sid=token();
   sessions.set(keyFor(sid),{expire:clock()+SESSION_MS,csrf:token()});
   return redirect(res,BASE,[cookie(SID,sid,SESSION_MS/1000),cookie(CSRF,'',0)]);
 }
 const server=createServer({requestTimeout:30000,headersTimeout:12000,keepAliveTimeout:5000,maxHeaderSize:16384},async(req,res)=>{
  try{
   // The proxy is the TLS boundary, not any user-supplied forwarded headers.
   // Only one configured browser origin; never derive it from the request.
   if(req.headers.host!==HOST||typeof req.url!=='string'||!req.url.startsWith('/')||req.url.startsWith('//')||req.url.includes('\\'))return jsonError(res,400,'invalid_request');
   const url=new URL(req.url,ORIGIN);
   if(url.origin!==ORIGIN)return jsonError(res,400,'invalid_request');
   const path=url.pathname,method=req.method,api=path.startsWith('/api/');
   if((method==='GET'||method==='HEAD')&&SITE_ICONS.has(path)){
     const icon=SITE_ICONS.get(path);
     return send(res,200,method==='GET'?icon:'',{'Content-Type':iconType(path),'Cache-Control':VERSIONED_ICONS.has(path)?'public, max-age=31536000, immutable':'public, max-age=86400','Content-Length':String(icon.length),'Content-Security-Policy':"default-src 'none'; sandbox"});
   }
   refreshCredential();
   const user=session(req);
   if(path==='/login'||path==='/change-code'){
     const change=path==='/change-code',kind=change?'change-code':'login';
     const respond=(_res,status=200,message='',notice='')=>respondForm(req,res,kind,status,message,notice);
     if(method==='GET'){
       if(change)return respond(res);
       if(user)return redirect(res,BASE);
       return respond(res,200,'',url.searchParams.get('changed')==='1'?'Код изменён. Войдите с новым кодом.':url.searchParams.get('changed')==='check'?'Код заменён. Проверьте вход с новым кодом; подтверждение записи на диск не получено.':'');
     }
     if(method!=='POST'||!trustedOrigin(req)||!formContent(req)){req.resume();return recoveryPage(res,kind);}
     if(Number(req.headers['content-length'])>8192){req.resume();return recoveryPage(res,kind,413,'Форма слишком большая. Откройте её заново.');}
     let fields;
     try{fields=formFields(await readLimited(req,8192),change?['csrf','current','newCode','confirmCode']:['csrf','password']);}
     catch{return recoveryPage(res,kind,400,'Не удалось прочитать форму. Откройте её заново.');}
     if(!fields||!validFormChallenge(req,kind,fields.csrf))
       return respond(res,403,'Форма устарела или браузер не передал её cookie. Введите код заново. Если окно встроено в другое приложение, откройте сайт в обычной вкладке Safari.');
     if(change){
       const problem=codeProblem(fields.newCode);
       if(problem)return respond(res,422,problem);
       if(fields.confirmCode!==fields.newCode)return respond(res,422,'Новый код и подтверждение не совпали.');
       if(fields.current===fields.newCode)return respond(res,422,'Выберите новый код, отличный от текущего.');
     }
     clean();
     if(failures.length>=12||credentialBusy)return respond(res,429,'Слишком много попыток или выполняется другая проверка. Повторите через минуту.');
     failures.push(clock());credentialBusy=true;
     try{
       const verified=refreshCredential();
       const ok=await verifyCode(verified,change?fields.current:fields.password);
       if(!ok)return respond(res,401,change?'Текущий код неверен. Ничего не изменилось.':'Не удалось войти. Проверьте код.');
       if(refreshCredential().raw!==verified.raw)return respond(res,409,'Код уже изменился. Введите действующий код.');
       if(!change)return loginSuccess(req,res);
       const encoded=await encodeCode(fields.newCode);
       // Do not invalidate sessions in the middle of an admitted family write.
       // No await between this check, atomic credential replacement and clearing.
       if(activeApiWrites)return respond(res,409,'Сейчас сохраняется анкета. Подождите и повторите смену кода.');
       let durable;
       try{durable=replaceCredential(credentialPath,verified.raw,encoded);}
       catch{
         refreshCredential();
         return respond(res,409,'Не удалось сохранить новый код. Возможно, он уже изменён на другом устройстве или хранилище недоступно.');
       }
       try{refreshCredential();}finally{sessions.clear();formChallenges.clear();}
       failures.length=0;
       return redirect(res,BASE+'login?changed='+(durable?'1':'check'),[cookie(SID,'',0),cookie(CSRF,'',0),cookie(CHANGE_CSRF,'',0)]);
     }finally{credentialBusy=false;}
   }
   if(!user){
     req.resume();
     return api?jsonError(res,401,'authentication_required'):redirect(res,BASE+'login');
   }
   if(path==='/logout'){
     if(method==='GET')return logoutPage(res,user);
     if(method!=='POST'||!trustedOrigin(req)||!formContent(req)){req.resume();return recoveryPage(res,'logout');}
     if(Number(req.headers['content-length'])>2048){req.resume();return recoveryPage(res,'logout',413,'Форма слишком большая. Откройте её заново.');}
     let fields;try{fields=formFields(await readLimited(req,2048),['csrf']);}catch{return recoveryPage(res,'logout',400,'Не удалось прочитать форму. Откройте её заново.');}
     if(!fields||!matches(fields.csrf,user.csrf))return logoutPage(res,user,403,'Форма выхода устарела. Подтвердите выход ещё раз.');
     sessions.delete(user.key);
     return redirect(res,BASE+'login',[cookie(SID,'',0),cookie(CSRF,'',0)]);
   }
   if(path==='/'&&method==='GET')return send(res,200,page,{'Content-Type':'text/html; charset=utf-8','Content-Security-Policy':PAGE_POLICY});
   if(!api)return jsonError(res,404,'not_found');
   // Administrative research endpoints have no network dispatch, despite
   // authenticated browser. Family's read-only findings remain available.
   if(path==='/api/submissions'||path.startsWith('/api/submissions/')||path==='/api/research'&&method!=='GET')return jsonError(res,404,'not_found');
   if(method!=='GET'&&method!=='POST')return jsonError(res,405,'method_not_allowed');
   if(method==='POST'&&(!trustedOrigin(req)||req.headers['x-family-write']!=='1'))return jsonError(res,403,'forbidden');
   const h=new Headers();
   for(const k of ['origin','sec-fetch-site','content-type','content-length','x-family-write','x-file-name']){
     const v=req.headers[k];if(typeof v==='string')h.set(k,v);
   }
   if(method==='POST'&&Number(req.headers['content-length'])>(path==='/api/files'?10*1024*1024:8*1024*1024+4096)){req.resume();return jsonError(res,413,'too_large');}
   const request=new Request(ORIGIN+url.pathname+url.search,{method,headers:h,
     ...(method==='POST'?{body:Readable.toWeb(req),duplex:'half'}:{})});
   const fileWrite=method==='POST'&&path==='/api/files';
   if(fileWrite&&activeFileWrites>=2){req.resume();return jsonError(res,429,'upload_busy');}
   let response;
   if(fileWrite)activeFileWrites++;
   if(method==='POST')activeApiWrites++;
   try{response=await backend.fetch(request,{DB:db,KIN_PROFILES:profiles,PAGE:page});}
   finally{if(method==='POST')activeApiWrites--;if(fileWrite)activeFileWrites--;}
   return await streamResponse(res,response);
  }catch{
   // Never print request details, response payloads or exception messages.
   if(!res.headersSent)jsonError(res,503,'temporarily_unavailable');
   else res.destroy();
  }
 });
 server.on('clientError',(_error,socket)=>{socket.destroy();});
 return server;
}

function readFile(path,max){
 const st=lstatSync(path);
 if(!st.isFile()||st.size>max)throw Error('configuration_unavailable');
 return readFileSync(path,'utf8');
}
async function main(){
 let db;
 try{
   // Both entry points require the private DB and expected environment.
   db=new Db('/data/family.sqlite3');
   if(process.argv[2]==='research'){
     const [method,path]=process.argv.slice(3);
     if(process.argv.length!==5||!['GET','POST'].includes(method)||typeof path!=='string')throw Error('bad_cli_request');
     const b=method==='POST'?JSON.parse(await readLimited(process.stdin,path==='/api/files'?14*1024*1024:512*1024+4096)):null;
     const result=await researchLocal(db,method,path,b);
     process.stdout.write(await result.text()+'\n');
     process.exitCode=result.ok?0:1;db.close();return;
   }
   if(process.argv.length!==2)throw Error('bad_cli_request');
   const page=readFile('/app/index.html',4*1024*1024);
   const profiles=readFile('/data/display-profiles.json',4096);
   const server=familyServer({db,page,profiles,credentialPath:CURRENT_FILE});
   server.on('error',()=>{process.stderr.write('server_unavailable\n');process.exitCode=1;try{db.close();}catch{}});
   server.listen(3000,'0.0.0.0');
   const stop=()=>{server.close(()=>{try{db.close();}catch{};process.exitCode=0;});};
   process.once('SIGTERM',stop);process.once('SIGINT',stop);
 }catch{
   if(db)try{db.close();}catch{}
   // Fixed code, no stack trace, no values.
   process.stderr.write('family_service_unavailable\n');process.exitCode=1;
 }
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)await main();
